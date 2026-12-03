import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { cuesFromDurations, parseSrt, toSrt, type Cue } from '../story.ts';
import { mimeOf } from '../store.ts';
import { clipLength, layoutClips, validateProject, type TimelineProject } from '../timeline.ts';
import { sliceRanges, type SliceSpec } from '../cuts.ts';
import { ProviderError, type GenContext, type GenOutput, type ProviderAdapter, type SlideshowSpec, type StoryMixSpec, type ToolSpec, type UpscaleSpec } from '../types.ts';

/** Video tools on the local machine through ffmpeg. They run in the same queue as AI jobs. */
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';
/** Real-ESRGAN ncnn-vulkan build (https://github.com/xinntao/Real-ESRGAN, "portable executable"). */
export const REALESRGAN = () => process.env.REALESRGAN_PATH || 'realesrgan-ncnn-vulkan';
export const REALESRGAN_MODELS = ['realesrgan-x4plus', 'realesrgan-x4plus-anime', 'realesr-animevideov3'];

/** True when the Real-ESRGAN program can be started. Checked again at most once a minute. */
let esrganCheck = { at: 0, ok: false, bin: '' };
export function hasRealesrgan() {
  const bin = REALESRGAN();
  if (Date.now() - esrganCheck.at < 60_000 && esrganCheck.bin === bin) return esrganCheck.ok;
  const r = spawnSync(bin, ['-h'], { timeout: 5000, stdio: 'ignore' });
  esrganCheck = { at: Date.now(), ok: !r.error, bin };
  return esrganCheck.ok;
}

export function run(bin: string, args: string[], signal?: AbortSignal, opts: { cwd?: string } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { signal, cwd: opts.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
    p.on('error', (e) =>
      reject(
        (e as NodeJS.ErrnoException).code === 'ENOENT'
          ? new ProviderError('invalid', `Không tìm thấy ${bin}. Cài ffmpeg hoặc đặt biến FFMPEG_PATH/FFPROBE_PATH.`)
          : e.name === 'AbortError'
            ? new ProviderError('canceled', 'Đã hủy')
            : e,
      ),
    );
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new ProviderError('invalid', `${path.basename(bin)} lỗi (${code}): ${err.trim().split('\n').slice(-3).join(' ')}`))));
  });
}

export async function probe(file: string, signal?: AbortSignal) {
  const out = await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], signal);
  const j = JSON.parse(out) as { format?: { duration?: string }; streams?: { codec_type: string; width?: number; height?: number; avg_frame_rate?: string; r_frame_rate?: string }[] };
  const v = j.streams?.find((s) => s.codec_type === 'video');
  const rate = (r?: string) => {
    const [a, b] = (r ?? '').split('/').map(Number);
    return a > 0 && b > 0 ? a / b : 0;
  };
  return {
    duration: Number(j.format?.duration ?? 0),
    width: v?.width ?? 0,
    height: v?.height ?? 0,
    fps: rate(v?.avg_frame_rate) || rate(v?.r_frame_rate) || 30,
    hasAudio: !!j.streams?.some((s) => s.codec_type === 'audio'),
  };
}

export async function extractLastFrame(video: string, outFile: string, signal?: AbortSignal) {
  // -sseof seeks from the end: fast even on long files.
  await run(FFMPEG, ['-y', '-sseof', '-0.25', '-i', video, '-update', '1', '-frames:v', '1', '-q:v', '2', outFile], signal);
  await fs.access(outFile).catch(async () => {
    const { duration } = await probe(video, signal);
    await run(FFMPEG, ['-y', '-ss', String(Math.max(0, duration - 0.1)), '-i', video, '-frames:v', '1', '-q:v', '2', outFile], signal);
  });
  return outFile;
}

/** Normalises every clip to the first clip's size, 30 fps and AAC audio (silent track if missing), then joins them. */
async function concat(files: string[], ctx: GenContext): Promise<GenOutput[]> {
  if (files.length < 2) throw new ProviderError('invalid', 'Cần ít nhất 2 video để ghép');
  const metas = await Promise.all(files.map((f) => probe(f, ctx.signal)));
  const W = metas[0].width - (metas[0].width % 2) || 1280;
  const H = metas[0].height - (metas[0].height % 2) || 720;
  const args: string[] = ['-y'];
  files.forEach((f) => args.push('-i', f));
  const filters: string[] = [];
  const labels: string[] = [];
  metas.forEach((m, i) => {
    filters.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}]`);
    if (m.hasAudio) filters.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`);
    else filters.push(`anullsrc=r=48000:cl=stereo,atrim=0:${m.duration.toFixed(3)}[a${i}]`);
    labels.push(`[v${i}][a${i}]`);
  });
  filters.push(`${labels.join('')}concat=n=${files.length}:v=1:a=1[v][a]`);
  const out = path.join(ctx.tmpDir, `concat-${Date.now()}.mp4`);
  args.push('-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out);
  await run(FFMPEG, args, ctx.signal);
  return [{ filePath: out, mimeType: 'video/mp4' }];
}

async function slice(file: string, every: number, ctx: GenContext): Promise<GenOutput[]> {
  const dir = path.join(ctx.tmpDir, `slice-${Date.now()}`);
  await fs.mkdir(dir, { recursive: true });
  await run(FFMPEG, ['-y', '-i', file, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-force_key_frames', `expr:gte(t,n_forced*${every})`, '-f', 'segment', '-segment_time', String(every), '-reset_timestamps', '1', path.join(dir, 'part-%03d.mp4')], ctx.signal);
  const parts = (await fs.readdir(dir)).sort();
  return parts.map((p) => ({ filePath: path.join(dir, p), mimeType: 'video/mp4' }));
}

async function frames(file: string, every: number, ctx: GenContext): Promise<GenOutput[]> {
  const dir = path.join(ctx.tmpDir, `frames-${Date.now()}`);
  await fs.mkdir(dir, { recursive: true });
  await run(FFMPEG, ['-y', '-i', file, '-vf', `fps=1/${every}`, '-q:v', '2', path.join(dir, 'frame-%04d.jpg')], ctx.signal);
  const list = (await fs.readdir(dir)).sort();
  return list.map((p) => ({ filePath: path.join(dir, p), mimeType: 'image/jpeg' }));
}

/**
 * Burns subtitles into the joined video. Inputs: [joined video, clip 1, clip 2, …] (or just the clip when the
 * story has one scene). Each cue lasts as long as its clip really is, so the text stays in sync even when a
 * model returned a different length than planned. Also returns the .srt file.
 */
async function subtitles(files: string[], tool: ToolSpec, ctx: GenContext): Promise<GenOutput[]> {
  const cues = tool.cues ?? [];
  if (!cues.length) throw new ProviderError('invalid', 'Không có dòng phụ đề');
  const main = files[0];
  const clips = files.length > cues.length ? files.slice(1, cues.length + 1) : files.slice(0, cues.length);
  if (clips.length !== cues.length) throw new ProviderError('invalid', `Có ${cues.length} dòng phụ đề nhưng ${clips.length} clip`);
  const durations = await Promise.all(clips.map(async (c) => (await probe(c, ctx.signal)).duration));
  const srt = toSrt(cuesFromDurations(cues, durations));
  // Relative file name + cwd: no path escaping problems inside the filter string (spaces, colons, Windows drives).
  await fs.writeFile(path.join(ctx.tmpDir, 'subs.srt'), srt, 'utf8');
  const style = SUB_STYLE(Math.max(8, Math.min(60, Math.round(tool.fontSize ?? 18))));
  const out = path.join(ctx.tmpDir, `subtitled-${Date.now()}.mp4`);
  await run(FFMPEG, ['-y', '-i', main, '-vf', `subtitles=subs.srt:charenc=UTF-8:force_style='${style}'`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'copy', '-movflags', '+faststart', out], ctx.signal, { cwd: ctx.tmpDir });
  const srtOut = path.join(ctx.tmpDir, `subtitles-${Date.now()}.srt`);
  await fs.writeFile(srtOut, srt, 'utf8');
  return [
    { filePath: out, mimeType: 'video/mp4' },
    { filePath: srtOut, mimeType: 'application/x-subrip' },
  ];
}

const SUB_STYLE = (size: number) =>
  `FontSize=${size},Outline=2,Shadow=0,BorderStyle=1,MarginV=${Math.round(size * 1.3)},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000`;

/** Output frame size for an aspect ratio; `size` is the short side (720 / 1080), even numbers only. */
export function frameSize(aspect = '16:9', size = 1080) {
  const [a, b] = aspect.split(':').map(Number);
  const r = a > 0 && b > 0 ? a / b : 16 / 9;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return r >= 1 ? { W: even(size * r), H: even(size) } : { W: even(size), H: even(size / r) };
}

/**
 * When each picture is on screen. With subtitles, picture i covers cue i, from its start to the next cue's start
 * (gaps stay on the previous picture, the first one starts at 0). With more cues than pictures, pictures are
 * spread evenly over the cues; with more pictures than cues, the extra ones are not used.
 */
export function slideTimeline(itemCount: number, cues: Cue[], secondsPerItem: number) {
  if (!cues.length) return Array.from({ length: itemCount }, (_, i) => ({ item: i, start: i * secondsPerItem, end: (i + 1) * secondsPerItem }));
  const end = cues[cues.length - 1].end + 0.5;
  const out: { item: number; start: number; end: number }[] = [];
  cues.forEach((c, i) => {
    const item = Math.min(itemCount - 1, Math.floor((i * itemCount) / cues.length));
    const start = i === 0 ? 0 : c.start;
    const stop = i + 1 < cues.length ? cues[i + 1].start : end;
    const last = out[out.length - 1];
    if (last && last.item === item) last.end = stop;
    else out.push({ item, start, end: stop });
  });
  return out.filter((s) => s.end - s.start > 0.04);
}

function motion(effect: string, i: number, frames: number) {
  const kinds = ['zoomIn', 'panRight', 'zoomOut', 'panLeft'];
  const e = effect === 'mixed' ? kinds[i % kinds.length] : effect;
  const p = `(on/${Math.max(1, frames - 1)})`;
  const cx = 'iw/2-(iw/zoom/2)';
  const cy = 'ih/2-(ih/zoom/2)';
  switch (e) {
    case 'zoomIn':
      return `z='1+0.15*${p}':x='${cx}':y='${cy}'`;
    case 'zoomOut':
      return `z='1.15-0.15*${p}':x='${cx}':y='${cy}'`;
    case 'panRight':
      return `z='1.15':x='(iw-iw/zoom)*${p}':y='${cy}'`;
    case 'panLeft':
      return `z='1.15':x='(iw-iw/zoom)*(1-${p})':y='${cy}'`;
    default:
      return `z='1':x='0':y='0'`;
  }
}

/** Pictures (or short clips) timed to a subtitle file, with Ken Burns motion, fades, optional audio and burned subtitles. */
async function slideshow(files: string[], spec: SlideshowSpec, ctx: GenContext): Promise<GenOutput[]> {
  const audio = spec.audioIndex !== undefined ? files[spec.audioIndex] : undefined;
  const items = files.filter((_, i) => i !== spec.audioIndex);
  if (!items.length) throw new ProviderError('invalid', 'Chưa có ảnh hoặc video');
  for (const f of items) if (!/^(image|video)\//.test(mimeOf(f))) throw new ProviderError('invalid', `Không phải ảnh/video: ${path.basename(f)}`);
  const cues = spec.srt?.trim() ? parseSrt(spec.srt) : [];
  if (spec.srt?.trim() && !cues.length) throw new ProviderError('invalid', 'Không đọc được file phụ đề');
  const timeline = slideTimeline(items.length, cues, Math.max(0.5, spec.secondsPerItem ?? 4));
  const { W, H } = frameSize(spec.aspectRatio, spec.size === 720 ? 720 : 1080);
  const FPS = 30;
  const fade = Math.max(0, Math.min(1.5, spec.fade ?? 0.3));
  const dir = path.join(ctx.tmpDir, `slides-${Date.now()}`);
  await fs.mkdir(dir, { recursive: true });
  const parts: string[] = [];
  for (const [i, seg] of timeline.entries()) {
    const dur = seg.end - seg.start;
    const frames = Math.max(1, Math.round(dur * FPS));
    const src = items[seg.item];
    const isVideo = mimeOf(src).startsWith('video/');
    const fit = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`;
    const f = Math.min(fade, dur / 3);
    const fades = f > 0 ? `,fade=t=in:st=0:d=${f.toFixed(3)},fade=t=out:st=${(dur - f).toFixed(3)}:d=${f.toFixed(3)}` : '';
    const vf = isVideo
      ? `${fit},fps=${FPS}${fades},format=yuv420p`
      : // Upscale before zoompan so slow zooms do not wobble.
        `${fit},scale=${W * 2}:${H * 2},zoompan=${motion(spec.effect ?? 'zoomIn', i, frames)}:d=${frames}:s=${W}x${H}:fps=${FPS}${fades},format=yuv420p`;
    const out = path.join(dir, `part-${String(i).padStart(4, '0')}.mp4`);
    const input = isVideo ? ['-stream_loop', '-1', '-i', src] : ['-i', src];
    await run(FFMPEG, ['-y', ...input, '-vf', vf, '-frames:v', String(frames), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', String(FPS), out], ctx.signal);
    parts.push(out);
    ctx.progress(((i + 1) / timeline.length) * 0.8);
  }
  await fs.writeFile(path.join(dir, 'list.txt'), parts.map((p) => `file '${path.basename(p)}'`).join('\n'));
  const joined = path.join(dir, 'joined.mp4');
  await run(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', joined], ctx.signal, { cwd: dir });

  const total = timeline[timeline.length - 1].end;
  const outputs: GenOutput[] = [];
  const args = ['-y', '-i', joined];
  if (audio) args.push('-i', audio);
  const burn = spec.burnSubtitles !== false && cues.length > 0;
  if (burn) {
    await fs.writeFile(path.join(dir, 'subs.srt'), toSrt(cues), 'utf8');
    args.push('-vf', `subtitles=subs.srt:charenc=UTF-8:force_style='${SUB_STYLE(Math.max(8, Math.min(60, Math.round(spec.fontSize ?? 18))))}'`);
  }
  args.push('-map', '0:v');
  if (audio) args.push('-map', '1:a', '-af', 'apad', '-c:a', 'aac', '-b:a', '192k');
  args.push('-t', total.toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
  const out = path.join(ctx.tmpDir, `slideshow-${Date.now()}.mp4`);
  args.push(out);
  await run(FFMPEG, args, ctx.signal, { cwd: dir });
  outputs.push({ filePath: out, mimeType: 'video/mp4' });
  if (cues.length) {
    const srtOut = path.join(ctx.tmpDir, `slideshow-${Date.now()}.srt`);
    await fs.writeFile(srtOut, toSrt(cues), 'utf8');
    outputs.push({ filePath: srtOut, mimeType: 'application/x-subrip' });
  }
  ctx.progress(1);
  return outputs;
}

/**
 * Renders a timeline project: every clip is first encoded to the same size / fps / audio format (images become
 * still clips), then the segments are joined (cut, fade through black, or crossfade), and finally the music /
 * voice-over tracks are mixed in and the subtitles burned. Writes the mp4 and, when there are subtitles, the .srt.
 */
async function renderTimeline(files: string[], p: TimelineProject, ctx: GenContext): Promise<GenOutput[]> {
  const problem = validateProject(p);
  if (problem) throw new ProviderError('invalid', problem);
  const fileOf = (src: string) => {
    const f = files[Number(src)];
    if (!f) throw new ProviderError('invalid', `Thiếu tệp đầu vào #${src}`);
    return f;
  };
  const { W, H } = frameSize(p.aspectRatio, p.size === 720 ? 720 : 1080);
  const FPS = 30;
  const dir = path.join(ctx.tmpDir, `timeline-${Date.now()}`);
  await fs.mkdir(dir, { recursive: true });
  const fadeD = p.transition.type === 'fade' ? Math.max(0, Math.min(2, p.transition.duration)) : 0;

  // 1. Normalise every clip.
  const parts: string[] = [];
  for (const [i, c] of p.clips.entries()) {
    const src = fileOf(c.src);
    const isImage = mimeOf(src).startsWith('image/');
    const len = clipLength(c);
    const info = isImage ? { hasAudio: false } : await probe(src, ctx.signal);
    const args = ['-y'];
    if (isImage) args.push('-loop', '1', '-t', len.toFixed(3), '-i', src);
    else args.push('-ss', c.in.toFixed(3), '-t', len.toFixed(3), '-i', src);
    if (!info.hasAudio) args.push('-f', 'lavfi', '-t', len.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
    const f = Math.min(fadeD, len / 3);
    let vf = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${FPS}`;
    let af = `aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${Math.max(0, Math.min(2, c.volume ?? 1))}`;
    if (f > 0) {
      const out = (len - f).toFixed(3);
      vf += `,fade=t=in:st=0:d=${f.toFixed(3)},fade=t=out:st=${out}:d=${f.toFixed(3)}`;
      af += `,afade=t=in:st=0:d=${f.toFixed(3)},afade=t=out:st=${out}:d=${f.toFixed(3)}`;
    }
    vf += ',format=yuv420p';
    const part = path.join(dir, `part-${String(i).padStart(4, '0')}.mp4`);
    args.push('-map', '0:v:0', '-map', info.hasAudio ? '0:a:0' : '1:a:0', '-vf', vf, '-af', af, '-t', len.toFixed(3));
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-r', String(FPS), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', part);
    await run(FFMPEG, args, ctx.signal);
    parts.push(part);
    ctx.progress(((i + 1) / p.clips.length) * 0.7);
  }

  // 2. Join.
  const { starts, total, overlap } = layoutClips(p);
  const joined = path.join(dir, 'joined.mp4');
  if (parts.length === 1) {
    await fs.copyFile(parts[0], joined);
  } else if (overlap > 0) {
    const args = ['-y'];
    for (const part of parts) args.push('-i', part);
    const g: string[] = [];
    let v = '[0:v]';
    let a = '[0:a]';
    for (let k = 1; k < parts.length; k++) {
      const last = k === parts.length - 1;
      const vo = last ? '[vout]' : `[v${k}]`;
      const ao = last ? '[aout]' : `[a${k}]`;
      g.push(`${v}[${k}:v]xfade=transition=fade:duration=${overlap.toFixed(3)}:offset=${starts[k].toFixed(3)}${vo}`);
      g.push(`${a}[${k}:a]acrossfade=d=${overlap.toFixed(3)}${ao}`);
      v = vo;
      a = ao;
    }
    await fs.writeFile(path.join(dir, 'xfade.txt'), g.join(';\n'));
    args.push('-/filter_complex', 'xfade.txt', '-map', '[vout]', '-map', '[aout]');
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', joined);
    await run(FFMPEG, args, ctx.signal, { cwd: dir });
  } else {
    await fs.writeFile(path.join(dir, 'list.txt'), parts.map((x) => `file '${path.basename(x)}'`).join('\n'));
    await run(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', joined], ctx.signal, { cwd: dir });
  }
  ctx.progress(0.85);

  // 3. Mix the audio tracks, burn subtitles.
  const cues = (p.subtitles ?? []).filter((c) => c.text.trim() && c.start < total).map((c) => ({ start: c.start, end: Math.min(c.end, total), text: c.text }));
  const audio = (p.audio ?? []).filter((a) => a.start < total);
  const args = ['-y', '-i', joined];
  const g: string[] = [];
  const mix = ['[0:a]'];
  for (const [k, a] of audio.entries()) {
    args.push('-i', fileOf(a.src));
    const trim = `atrim=start=${Math.max(0, a.in ?? 0).toFixed(3)}${a.length ? `:duration=${a.length.toFixed(3)}` : ''}`;
    const ms = Math.round(a.start * 1000);
    g.push(`[${k + 1}:a]${trim},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${Math.max(0, Math.min(2, a.volume))},adelay=${ms}|${ms}[m${k}]`);
    mix.push(`[m${k}]`);
  }
  if (audio.length) g.push(`${mix.join('')}amix=inputs=${mix.length}:duration=first:normalize=0[aout]`);
  const burn = p.burnSubtitles && cues.length > 0;
  if (burn) {
    await fs.writeFile(path.join(dir, 'subs.srt'), toSrt(cues), 'utf8');
    g.push(`[0:v]subtitles=subs.srt:charenc=UTF-8:force_style='${SUB_STYLE(Math.max(8, Math.min(60, Math.round(p.fontSize || 18))))}'[vout]`);
  }
  if (g.length) {
    await fs.writeFile(path.join(dir, 'final.txt'), g.join(';\n'));
    args.push('-/filter_complex', 'final.txt');
  }
  args.push('-map', burn ? '[vout]' : '0:v', '-map', audio.length ? '[aout]' : '0:a');
  args.push(...(burn ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'] : ['-c:v', 'copy']));
  args.push(...(audio.length ? ['-c:a', 'aac', '-b:a', '192k'] : ['-c:a', 'copy']));
  const out = path.join(ctx.tmpDir, `timeline-${Date.now()}.mp4`);
  args.push('-t', total.toFixed(3), '-movflags', '+faststart', out);
  await run(FFMPEG, args, ctx.signal, { cwd: dir });
  const outputs: GenOutput[] = [{ filePath: out, mimeType: 'video/mp4' }];
  if (cues.length) {
    const srtOut = path.join(ctx.tmpDir, `timeline-${Date.now()}.srt`);
    await fs.writeFile(srtOut, toSrt(cues), 'utf8');
    outputs.push({ filePath: srtOut, mimeType: 'application/x-subrip' });
  }
  ctx.progress(1);
  return outputs;
}

/** Model's own scale: animevideov3 can do 2/3/4, the x4plus models only 4 (resized afterwards). */
const nativeScale = (model: string, want: number) => (model === 'realesr-animevideov3' ? want : 4);

/** Runs Real-ESRGAN on one image file or a folder of frames. */
async function esrgan(input: string, output: string, spec: UpscaleSpec, ctx: GenContext) {
  const model = REALESRGAN_MODELS.includes(spec.model ?? '') ? spec.model! : 'realesrgan-x4plus';
  const args = ['-i', input, '-o', output, '-n', model, '-s', String(nativeScale(model, spec.scale)), '-f', 'png'];
  try {
    await run(REALESRGAN(), args, ctx.signal);
  } catch (e) {
    if (e instanceof ProviderError && /Không tìm thấy/.test(e.message))
      throw new ProviderError('invalid', 'Chưa cài Real-ESRGAN: tải bản realesrgan-ncnn-vulkan, giải nén rồi đặt biến REALESRGAN_PATH tới tệp chạy (kèm thư mục models), hoặc chọn kiểu ffmpeg.');
    throw e;
  }
}

/**
 * Upscales an image or a video by `scale`. Real-ESRGAN works frame by frame on videos (slow on long clips: about
 * 30 frames per second of video); the original sound is kept. Output is scaled exactly W×scale, H×scale.
 */
async function upscale(file: string, spec: UpscaleSpec, ctx: GenContext): Promise<GenOutput[]> {
  const scale = ([2, 3, 4].includes(spec.scale) ? spec.scale : 2) as 2 | 3 | 4;
  const mime = mimeOf(file);
  const isVideo = mime.startsWith('video/');
  if (!isVideo && !mime.startsWith('image/')) throw new ProviderError('invalid', `Không phải ảnh/video: ${path.basename(file)}`);
  const info = await probe(file, ctx.signal);
  if (!info.width || !info.height) throw new ProviderError('invalid', 'Không đọc được kích thước');
  const W = Math.round((info.width * scale) / 2) * 2;
  const H = Math.round((info.height * scale) / 2) * 2;
  if (W * H > 7680 * 4320) throw new ProviderError('invalid', `Kết quả ${W}×${H} lớn hơn 8K, chọn hệ số nhỏ hơn`);
  const resize = `scale=${W}:${H}:flags=lanczos`;
  const stamp = Date.now();
  const base = path.basename(file).replace(/\.[^.]+$/, '');

  if (!isVideo) {
    const out = path.join(ctx.tmpDir, `${base}-x${scale}-${stamp}.png`);
    if (spec.engine === 'ffmpeg') {
      await run(FFMPEG, ['-y', '-i', file, '-vf', `${resize},unsharp=5:5:0.6`, '-frames:v', '1', out], ctx.signal);
    } else {
      const raw = path.join(ctx.tmpDir, `esrgan-${stamp}.png`);
      await esrgan(file, raw, { ...spec, scale }, ctx);
      // Bring the model's own scale to the one asked for (no-op when equal).
      await run(FFMPEG, ['-y', '-i', raw, '-vf', resize, '-frames:v', '1', out], ctx.signal);
    }
    ctx.progress(1);
    return [{ filePath: out, mimeType: 'image/png' }];
  }

  const out = path.join(ctx.tmpDir, `${base}-x${scale}-${stamp}.mp4`);
  const enc = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  if (spec.engine === 'ffmpeg') {
    await run(FFMPEG, ['-y', '-i', file, '-vf', `${resize},unsharp=5:5:0.5`, ...enc, '-c:a', 'copy', out], ctx.signal);
    ctx.progress(1);
    return [{ filePath: out, mimeType: 'video/mp4' }];
  }
  const frames = Math.round(info.duration * info.fps);
  if (frames > 18_000) throw new ProviderError('invalid', `Video quá dài cho Real-ESRGAN (${frames} khung hình, tối đa 18000); cắt ngắn hoặc chọn ffmpeg`);
  const dir = path.join(ctx.tmpDir, `upscale-${stamp}`);
  await fs.mkdir(path.join(dir, 'in'), { recursive: true });
  await fs.mkdir(path.join(dir, 'out'), { recursive: true });
  await run(FFMPEG, ['-y', '-i', file, '-fps_mode', 'passthrough', path.join(dir, 'in', '%08d.png')], ctx.signal);
  ctx.progress(0.1);
  await esrgan(path.join(dir, 'in'), path.join(dir, 'out'), { ...spec, scale }, ctx);
  ctx.progress(0.9);
  const fps = info.fps.toFixed(5);
  const args = ['-y', '-framerate', fps, '-i', path.join(dir, 'out', '%08d.png'), '-i', file, '-map', '0:v', '-map', '1:a?', '-vf', resize, ...enc, '-c:a', 'copy', '-shortest', out];
  await run(FFMPEG, args, ctx.signal);
  await fs.rm(dir, { recursive: true, force: true });
  ctx.progress(1);
  return [{ filePath: out, mimeType: 'video/mp4' }];
}

/**
 * Joins voice clips one after another with `gap` seconds of silence between them, to mp3. When the job has one
 * text line per clip (`cues`), also writes the .srt: each line lasts exactly as long as its clip.
 */
async function audioJoin(files: string[], tool: ToolSpec, ctx: GenContext): Promise<GenOutput[]> {
  for (const f of files) if (!/^(audio|video)\//.test(mimeOf(f))) throw new ProviderError('invalid', `Không phải tệp âm thanh: ${path.basename(f)}`);
  const gap = Math.max(0, Math.min(10, tool.gap ?? 0.3));
  const durations = await Promise.all(files.map(async (f) => (await probe(f, ctx.signal)).duration));
  const args = ['-y'];
  files.forEach((f) => args.push('-i', f));
  const g = files.map((_, i) => `[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo${i < files.length - 1 && gap > 0 ? `,apad=pad_dur=${gap.toFixed(3)}` : ''}[a${i}]`);
  g.push(`${files.map((_, i) => `[a${i}]`).join('')}concat=n=${files.length}:v=0:a=1[out]`);
  const stamp = Date.now();
  const out = path.join(ctx.tmpDir, `voice-${stamp}.mp3`);
  args.push('-filter_complex', g.join(';'), '-map', '[out]', '-c:a', 'libmp3lame', '-b:a', '192k', out);
  await run(FFMPEG, args, ctx.signal);
  const outputs: GenOutput[] = [{ filePath: out, mimeType: 'audio/mpeg' }];
  const lines = tool.cues ?? [];
  if (lines.length === files.length) {
    let t = 0;
    const cues = lines.map((text, i) => {
      const c = { start: t, end: t + durations[i], text };
      t += durations[i] + gap;
      return c;
    });
    const srt = path.join(ctx.tmpDir, `voice-${stamp}.srt`);
    await fs.writeFile(srt, toSrt(cues), 'utf8');
    outputs.push({ filePath: srt, mimeType: 'application/x-subrip' });
  }
  ctx.progress(1);
  return outputs;
}

/** Story Machine: lays voice clips at the start of their scenes, adds looped music, keeps the picture as it is. */
async function storyMix(all: string[], spec: StoryMixSpec, ctx: GenContext): Promise<GenOutput[]> {
  // The subtitle step also hands over its .srt: not a media input here.
  const files = all.filter((f) => !/\.srt$/i.test(f));
  const off = spec.music ? 1 : 0;
  const music = spec.music ? files[0] : undefined;
  const main = files[off];
  const clips = files.slice(off + 1, off + 1 + spec.scenes);
  const voices = files.slice(off + 1 + spec.scenes);
  if (!main || clips.length !== spec.scenes || voices.length !== spec.voiceAt.length) throw new ProviderError('invalid', 'Thiếu tệp để trộn âm thanh');
  const [info, ...lens] = await Promise.all([main, ...clips].map((f) => probe(f, ctx.signal)));
  const starts: number[] = [];
  let t = 0;
  for (const l of lens) {
    starts.push(t);
    t += l.duration;
  }
  const total = info.duration;
  const args = ['-y', '-i', main];
  const g: string[] = [];
  const mix: string[] = [];
  if (info.hasAudio) {
    g.push(`[0:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.videoVolume}[base]`);
    mix.push('[base]');
  }
  let k = 1;
  for (const [i, v] of voices.entries()) {
    args.push('-i', v);
    const scene = spec.voiceAt[i];
    const ms = Math.round((starts[scene] ?? 0) * 1000);
    const vlen = (await probe(v, ctx.signal)).duration;
    if (vlen > (lens[scene]?.duration ?? 0) + 0.3) ctx.log(`Lời cảnh ${scene + 1} dài ${vlen.toFixed(1)} giây, cảnh chỉ ${(lens[scene]?.duration ?? 0).toFixed(1)} giây: đọc tràn sang cảnh sau`);
    g.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.voiceVolume},adelay=${ms}|${ms}[v${i}]`);
    mix.push(`[v${i}]`);
    k++;
  }
  if (music) {
    args.push('-stream_loop', '-1', '-i', music);
    const fade = Math.min(3, total / 4);
    g.push(`[${k}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${total.toFixed(3)},volume=${spec.musicVolume},afade=t=out:st=${(total - fade).toFixed(3)}:d=${fade.toFixed(3)}[m]`);
    mix.push('[m]');
  }
  if (!mix.length) throw new ProviderError('invalid', 'Không có âm thanh để trộn');
  // A silent bed as long as the video sets the length of the mix.
  g.push(`anullsrc=r=48000:cl=stereo,atrim=0:${total.toFixed(3)}[bed]`);
  g.push(`[bed]${mix.join('')}amix=inputs=${mix.length + 1}:duration=first:normalize=0[aout]`);
  const out = path.join(ctx.tmpDir, `story-${Date.now()}.mp4`);
  args.push('-filter_complex', g.join(';'), '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', total.toFixed(3), '-movflags', '+faststart', out);
  await run(FFMPEG, args, ctx.signal);
  ctx.progress(1);
  return [{ filePath: out, mimeType: 'video/mp4' }];
}

/** Cuts exact pieces (re-encoded so every piece starts on its own frame). */
async function slicePieces(file: string, spec: SliceSpec, ctx: GenContext): Promise<GenOutput[]> {
  const info = await probe(file, ctx.signal);
  let ranges: [number, number][];
  try {
    ranges = sliceRanges(spec, info.duration);
  } catch (e) {
    throw new ProviderError('invalid', (e as Error).message);
  }
  const dir = path.join(ctx.tmpDir, `slice-${Date.now()}`);
  await fs.mkdir(dir, { recursive: true });
  const out: GenOutput[] = [];
  for (const [i, [a, b]] of ranges.entries()) {
    const f = path.join(dir, `part-${String(i + 1).padStart(3, '0')}.mp4`);
    await run(FFMPEG, ['-y', '-ss', a.toFixed(3), '-i', file, '-t', (b - a).toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', f], ctx.signal);
    out.push({ filePath: f, mimeType: 'video/mp4' });
    ctx.progress((i + 1) / ranges.length);
  }
  return out;
}

/** N frames spread evenly (middle of each Nth), or one frame at each scene change (plus the first). */
async function framesBy(file: string, spec: NonNullable<ToolSpec['frames']>, ctx: GenContext): Promise<GenOutput[]> {
  const dir = path.join(ctx.tmpDir, `frames-${Date.now()}`);
  await fs.mkdir(dir, { recursive: true });
  if (spec.mode === 'scene') {
    const th = Math.max(0.05, Math.min(0.9, spec.threshold ?? 0.3));
    await run(FFMPEG, ['-y', '-i', file, '-vf', `select='eq(n\\,0)+gt(scene\\,${th})'`, '-fps_mode', 'vfr', '-frames:v', '500', '-q:v', '2', path.join(dir, 'scene-%04d.jpg')], ctx.signal);
  } else {
    const n = Math.max(1, Math.min(500, Math.round(spec.count ?? 10)));
    const { duration } = await probe(file, ctx.signal);
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) * duration) / n;
      await run(FFMPEG, ['-y', '-ss', t.toFixed(3), '-i', file, '-frames:v', '1', '-q:v', '2', path.join(dir, `frame-${String(i + 1).padStart(4, '0')}.jpg`)], ctx.signal);
      ctx.progress((i + 1) / n);
    }
  }
  return (await fs.readdir(dir)).sort().map((p) => ({ filePath: path.join(dir, p), mimeType: 'image/jpeg' }));
}

/** Join with head/tail trims and a transition: built as a timeline project on the first clip's frame. */
async function joinTrimmed(files: string[], spec: NonNullable<ToolSpec['join']>, ctx: GenContext): Promise<GenOutput[]> {
  if (files.length < 2) throw new ProviderError('invalid', 'Cần ít nhất 2 video để ghép');
  const metas = await Promise.all(files.map((f) => probe(f, ctx.signal)));
  const head = Math.max(0, spec.trimStart ?? 0);
  const tail = Math.max(0, spec.trimEnd ?? 0);
  const clips = metas.map((m, i) => {
    const out = m.duration - tail;
    if (out - head < 0.3) throw new ProviderError('invalid', `Video ${i + 1} (${m.duration.toFixed(1)} giây) quá ngắn để cắt ${head} giây đầu và ${tail} giây cuối`);
    return { id: String(i), src: String(i), in: head, out, duration: m.duration, volume: 1 };
  });
  const { width: w, height: h } = metas[0];
  const project: TimelineProject = {
    clips,
    audio: [],
    subtitles: [],
    transition: { type: spec.transition ?? 'none', duration: Math.max(0.1, Math.min(2, spec.duration ?? 0.5)) },
    aspectRatio: w && h ? `${w}:${h}` : '16:9',
    size: Math.min(w, h) >= 1000 ? 1080 : 720,
    fontSize: 18,
    burnSubtitles: false,
  };
  return renderTimeline(files, project, ctx);
}

export const localProvider: ProviderAdapter = {
  id: 'local',
  label: 'Công cụ video trên máy (ffmpeg)',
  needsCredential: false,
  models: [
    { id: 'concat', label: 'Ghép video', kind: 'tool' },
    { id: 'lastFrame', label: 'Lấy khung hình cuối', kind: 'tool' },
    { id: 'slice', label: 'Chia video theo giây', kind: 'tool' },
    { id: 'frames', label: 'Xuất khung hình', kind: 'tool' },
    { id: 'subtitles', label: 'Chèn phụ đề', kind: 'tool' },
    { id: 'slideshow', label: 'Slideshow theo phụ đề', kind: 'tool' },
    { id: 'timeline', label: 'Xuất timeline', kind: 'tool' },
    { id: 'upscale', label: 'Nâng độ phân giải', kind: 'tool' },
    { id: 'audioJoin', label: 'Ghép âm thanh', kind: 'tool' },
    { id: 'storyMix', label: 'Trộn lời dẫn và nhạc', kind: 'tool' },
  ],
  async generate(req, ctx) {
    const files = req.inputFiles ?? [];
    const op = req.tool?.op ?? (req.model as 'concat');
    if (!files.length) throw new ProviderError('invalid', 'Chưa có tệp đầu vào');
    switch (op) {
      case 'concat': {
        const j = req.tool?.join;
        if (j && (j.trimStart || j.trimEnd || (j.transition && j.transition !== 'none'))) return joinTrimmed(files, j, ctx);
        return concat(files, ctx);
      }
      case 'lastFrame': {
        const out = path.join(ctx.tmpDir, `lastframe-${Date.now()}.jpg`);
        await extractLastFrame(files[0], out, ctx.signal);
        return [{ filePath: out, mimeType: 'image/jpeg' }];
      }
      case 'slice': {
        const sp = req.tool?.slice;
        if (sp && sp.mode !== 'every') return (await Promise.all(files.map((f) => slicePieces(f, sp, ctx)))).flat();
        return (await Promise.all(files.map((f) => slice(f, Math.max(1, sp?.everySeconds ?? req.tool?.everySeconds ?? 8), ctx)))).flat();
      }
      case 'frames': {
        const fr = req.tool?.frames;
        if (fr && fr.mode !== 'every') return (await Promise.all(files.map((f) => framesBy(f, fr, ctx)))).flat();
        return (await Promise.all(files.map((f) => frames(f, Math.max(0.05, req.tool?.everySeconds ?? 1), ctx)))).flat();
      }
      case 'subtitles':
        return subtitles(files, req.tool!, ctx);
      case 'slideshow':
        return slideshow(files, req.tool?.slideshow ?? {}, ctx);
      case 'storyMix':
        if (!req.tool?.storyMix) throw new ProviderError('invalid', 'Thiếu cấu hình trộn');
        return storyMix(files, req.tool.storyMix, ctx);
      case 'audioJoin':
        return audioJoin(files, req.tool!, ctx);
      case 'upscale':
        return (await Promise.all(files.map((f) => upscale(f, req.tool?.upscale ?? { engine: 'ffmpeg', scale: 2 }, ctx)))).flat();
      case 'timeline':
        if (!req.tool?.timeline) throw new ProviderError('invalid', 'Thiếu dự án timeline');
        return renderTimeline(files, req.tool.timeline, ctx);
      default:
        throw new ProviderError('invalid', `Công cụ không hỗ trợ: ${op}`);
    }
  },
};
