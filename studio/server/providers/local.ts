import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { cuesFromDurations, toSrt } from '../story.ts';
import { ProviderError, type GenContext, type GenOutput, type ProviderAdapter, type ToolSpec } from '../types.ts';

/** Video tools on the local machine through ffmpeg. They run in the same queue as AI jobs. */
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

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
  const j = JSON.parse(out) as { format?: { duration?: string }; streams?: { codec_type: string; width?: number; height?: number }[] };
  const v = j.streams?.find((s) => s.codec_type === 'video');
  return {
    duration: Number(j.format?.duration ?? 0),
    width: v?.width ?? 0,
    height: v?.height ?? 0,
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
  const size = Math.max(8, Math.min(60, Math.round(tool.fontSize ?? 18)));
  const style = `FontSize=${size},Outline=2,Shadow=0,BorderStyle=1,MarginV=${Math.round(size * 1.3)},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000`;
  const out = path.join(ctx.tmpDir, `subtitled-${Date.now()}.mp4`);
  await run(FFMPEG, ['-y', '-i', main, '-vf', `subtitles=subs.srt:charenc=UTF-8:force_style='${style}'`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'copy', '-movflags', '+faststart', out], ctx.signal, { cwd: ctx.tmpDir });
  const srtOut = path.join(ctx.tmpDir, `subtitles-${Date.now()}.srt`);
  await fs.writeFile(srtOut, srt, 'utf8');
  return [
    { filePath: out, mimeType: 'video/mp4' },
    { filePath: srtOut, mimeType: 'application/x-subrip' },
  ];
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
  ],
  async generate(req, ctx) {
    const files = req.inputFiles ?? [];
    const op = req.tool?.op ?? (req.model as 'concat');
    if (!files.length) throw new ProviderError('invalid', 'Chưa có tệp đầu vào');
    switch (op) {
      case 'concat':
        return concat(files, ctx);
      case 'lastFrame': {
        const out = path.join(ctx.tmpDir, `lastframe-${Date.now()}.jpg`);
        await extractLastFrame(files[0], out, ctx.signal);
        return [{ filePath: out, mimeType: 'image/jpeg' }];
      }
      case 'slice':
        return (await Promise.all(files.map((f) => slice(f, Math.max(1, req.tool?.everySeconds ?? 8), ctx)))).flat();
      case 'frames':
        return (await Promise.all(files.map((f) => frames(f, Math.max(0.05, req.tool?.everySeconds ?? 1), ctx)))).flat();
      case 'subtitles':
        return subtitles(files, req.tool!, ctx);
      default:
        throw new ProviderError('invalid', `Công cụ không hỗ trợ: ${op}`);
    }
  },
};
