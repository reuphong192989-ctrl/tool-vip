import type { CharacterLibrary } from './characters.ts';
import { composeBatch, type StageSpec } from './compose.ts';
import { CATEGORIES, parsePrompts, pickLlm } from './llm.ts';
import { parsePromptLine } from './prompts.ts';
import { parseSrt, type Cue } from './srt.ts';
import { ProviderError, type JobInput, type ModelInfo, type ProviderAdapter, type RefImage, type Settings, type TextRequest } from './types.ts';

export { parseSrt, toSrt, type Cue } from './srt.ts';

/**
 * Story Machine: topic, script or subtitle file → storyboard (one row per shot: narration line, image prompt,
 * video prompt, seconds) → one batch: image → video per scene (or chained scenes), joined, with subtitles burned in.
 */

export interface Scene {
  /** Narration / subtitle line shown under this shot. */
  text: string;
  /** Prompt for the start frame. */
  image: string;
  /** Prompt for the motion, camera and sound of the shot. */
  video: string;
  seconds: number;
}

export interface Storyboard {
  title: string;
  scenes: Scene[];
}

export interface PlanRequest {
  source: 'topic' | 'script' | 'srt';
  text: string;
  /** topic: how many scenes; script: upper bound (0 = let the model decide). */
  scenes?: number;
  seconds?: number;
  /** Video category from CATEGORIES.video. */
  category?: string;
  /** Free text: "Pixar 3D", "phim tài liệu màu ấm"… repeated in every prompt. */
  style?: string;
  aspectRatio?: string;
  /** Narration language: 'same' as the source (default) or a language name, e.g. "Vietnamese". */
  narration?: string;
  refs?: string[];
  provider?: string;
  model?: string;
}

export interface PlanDeps {
  providers: Map<string, ProviderAdapter>;
  settings: Settings;
  characters: CharacterLibrary;
  loadImage: (rel: string) => Promise<RefImage>;
  withCredential: <T>(provider: string, fn: (credential: string) => Promise<T>, signal?: AbortSignal) => Promise<T>;
  signal?: AbortSignal;
}

const MAX_SCENES = 60;
const MAX_CUES = 300;
const CUES_PER_CALL = 20;
const WORDS_PER_SECOND = 2.5;

/** Subtitle cues laid end to end on the real clip lengths (clips may differ from the planned seconds). */
export function cuesFromDurations(texts: string[], durations: number[]): Cue[] {
  let t = 0;
  return texts.map((text, i) => {
    const start = t;
    t += durations[i] ?? 0;
    return { start, end: t, text };
  });
}

// ---------- planning with the LLM ----------

function storySystem(req: PlanRequest, count: number | null, seconds: number) {
  const cat = CATEGORIES.video[req.category ?? ''] ?? CATEGORIES.video.default;
  const words = Math.max(4, Math.round(seconds * WORDS_PER_SECOND));
  const narration = !req.narration || req.narration === 'same' ? 'the same language as the source' : req.narration;
  const task =
    req.source === 'topic'
      ? `Write a short story about the topic as ${count} consecutive shots.`
      : req.source === 'script'
        ? `Split the script into consecutive shots, in order${count ? `, at most ${count}` : ''}. The "text" of each shot is the script's own words, verbatim, covering the whole script with nothing left out and nothing rewritten.`
        : 'Each numbered subtitle line is one shot, in order. Copy the line into "text" unchanged and write the prompts for it. Return exactly one shot per line.';
  return [
    'You are the storyboard writer of an AI video pipeline. Each shot becomes: one still image (the first frame) from an image model, then a video clip that starts from that image from a video model (Veo), then all clips are joined with the narration as subtitles.',
    task,
    '',
    'For every shot write:',
    `- "text": the narration / subtitle line in ${narration}, at most ${words} words so it can be read in ${seconds} seconds.`,
    '- "image": an English prompt for the first frame: subject, setting, composition, lighting, colour palette and style. 40-90 words.',
    '- "video": an English prompt for the clip that starts from that frame: what moves, camera movement, framing changes, mood, and sound (ambience, effects, music; dialogue in quotes in its original language). 30-80 words. No on-screen text or captions.',
    '',
    'Rules:',
    '- Every prompt is read on its own by a model that never sees the other shots. Repeat the visual style, the setting details and each character\'s look in every image prompt so the shots match.',
    `- Treatment: ${cat.guide}`,
    req.style?.trim() ? `- Visual style for every shot: ${req.style.trim()}` : '- Keep one consistent visual style for every shot.',
    req.aspectRatio ? `- Frame for ${req.aspectRatio}.` : '',
    '- Tokens like @Name are saved characters. Keep @Name exactly as written in the prompts where that character appears; their look comes from the character notes given.',
    '- Vary shot sizes and angles from shot to shot; keep continuity of place, time of day and wardrobe.',
    '- No real brand names, logos, watermarks or text overlays unless the source asks for them.',
    '',
    'Answer with JSON only: {"title": "...", "scenes": [{"text": "...", "image": "...", "video": "..."}]}',
  ]
    .filter((l) => l !== '')
    .join('\n');
}

interface RawScene {
  text?: unknown;
  image?: unknown;
  video?: unknown;
}

function parseBoard(answer: string): { title: string; scenes: RawScene[] } {
  const clean = answer.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    const j = JSON.parse(clean.slice(Math.max(0, clean.indexOf('{'))));
    const scenes = Array.isArray(j?.scenes) ? j.scenes : Array.isArray(j?.shots) ? j.shots : [];
    return { title: typeof j?.title === 'string' ? j.title : '', scenes };
  } catch {
    // Fall back to a plain list: each line becomes a scene whose prompts are the line itself.
    return { title: '', scenes: parsePrompts(answer).map((p) => ({ text: '', image: p, video: p })) };
  }
}

const str = (v: unknown) =>
  String(v ?? '')
    .replace(/\s*\n\s*/g, ' ')
    .trim();

export async function planStory(req: PlanRequest, deps: PlanDeps): Promise<Storyboard & { warnings: string[]; provider: string; model: string }> {
  const source = req.source === 'script' || req.source === 'srt' ? req.source : 'topic';
  const text = String(req.text ?? '').trim();
  if (!text) throw new ProviderError('invalid', source === 'srt' ? 'Chưa có nội dung phụ đề' : source === 'script' ? 'Chưa có kịch bản' : 'Chưa có chủ đề');
  const seconds = Math.max(2, Math.min(20, Math.round(req.seconds ?? 8)));
  const { provider, model } = pickLlm(deps, req.provider, req.model);
  const adapter = deps.providers.get(provider)!;
  const maxImages = adapter.models.find((m) => m.id === model)?.maxRefs ?? 10;
  const images = await Promise.all([...new Set(req.refs ?? [])].slice(0, maxImages).map(deps.loadImage));
  const warnings: string[] = [];

  const mentions = parsePromptLine(text).mentions;
  const cast = mentions
    .map((m) => deps.characters.findByName(m))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => `@${c.name}: ${[c.notes, c.voice ? `voice: ${c.voice}` : ''].filter(Boolean).join('; ') || '(no notes)'}`);
  const unknown = mentions.filter((m) => !deps.characters.findByName(m));
  if (unknown.length) warnings.push(`Chưa có nhân vật ${unknown.map((u) => '@' + u).join(', ')}`);

  const ask = async (system: string, user: string) => {
    const r: TextRequest = { model, system, prompt: user, images, temperature: 0.8, json: true };
    const answer = await deps.withCredential(provider, (credential) => adapter.complete!(r, { credential, signal: deps.signal ?? new AbortController().signal }), deps.signal);
    return parseBoard(answer);
  };
  const castBlock = cast.length ? ['', 'CHARACTERS (keep the @Name tokens):', ...cast] : [];

  if (source === 'srt') {
    const cues = parseSrt(text);
    if (!cues.length) throw new ProviderError('invalid', 'Không đọc được dòng phụ đề nào (cần định dạng .srt)');
    if (cues.length > MAX_CUES) throw new ProviderError('invalid', `Tối đa ${MAX_CUES} dòng phụ đề mỗi lần`);
    const scenes: Scene[] = [];
    let title = '';
    for (let i = 0; i < cues.length; i += CUES_PER_CALL) {
      const chunk = cues.slice(i, i + CUES_PER_CALL);
      const context = i > 0 ? ['', 'Earlier lines (for context only, already done):', ...cues.slice(Math.max(0, i - 3), i).map((c) => `- ${c.text}`)] : [];
      const user = ['SUBTITLE LINES:', ...chunk.map((c, k) => `${k + 1}. ${c.text}`), ...context, ...castBlock].join('\n');
      const board = await ask(storySystem(req, chunk.length, seconds), user);
      title ||= board.title;
      if (board.scenes.length !== chunk.length) warnings.push(`Dòng ${i + 1}-${i + chunk.length}: LLM trả ${board.scenes.length}/${chunk.length} cảnh, phần thiếu dùng lời thoại làm prompt`);
      chunk.forEach((c, k) => {
        const s = board.scenes[k] ?? {};
        scenes.push({
          text: c.text,
          image: str(s.image) || c.text,
          video: str(s.video) || str(s.image) || c.text,
          seconds: Math.max(1, Math.round((c.end - c.start) * 10) / 10),
        });
      });
    }
    return { title, scenes, warnings, provider, model };
  }

  const count = source === 'topic' ? Math.max(1, Math.min(MAX_SCENES, Math.round(req.scenes ?? 6))) : req.scenes ? Math.max(1, Math.min(MAX_SCENES, Math.round(req.scenes))) : null;
  const user = [source === 'topic' ? `TOPIC: ${text}` : `SCRIPT:\n${text}`, ...castBlock].join('\n');
  const board = await ask(storySystem({ ...req, source }, count, seconds), user);
  let scenes = board.scenes
    .map((s) => ({ text: str(s.text), image: str(s.image), video: str(s.video) || str(s.image), seconds }))
    .filter((s) => s.image || s.video);
  if (!scenes.length) throw new ProviderError('transient', 'LLM không trả về cảnh nào, thử lại');
  if (scenes.length > MAX_SCENES) {
    warnings.push(`Chỉ giữ ${MAX_SCENES} cảnh đầu`);
    scenes = scenes.slice(0, MAX_SCENES);
  }
  if (source === 'topic' && scenes.length !== count) warnings.push(`LLM viết ${scenes.length} cảnh thay vì ${count}`);
  return { title: board.title, scenes, warnings, provider, model };
}

// ---------- rendering ----------

/** Snap a wish to the durations a model accepts (nearest, ties go up). */
export function snapSeconds(wish: number, allowed?: number[]) {
  if (!allowed?.length) return Math.max(1, Math.round(wish));
  return [...allowed].sort((a, b) => Math.abs(a - wish) - Math.abs(b - wish) || b - a)[0];
}

export interface RenderRequest {
  title?: string;
  scenes: Scene[];
  /** imageToVideo: image then video per scene. chain: each scene continues from the last frame of the previous one. video: text to video per scene. */
  mode?: 'imageToVideo' | 'chain' | 'video';
  image?: StageSpec;
  video: StageSpec;
  subtitles?: { enabled?: boolean; fontSize?: number };
  /** Voice-over: each scene's narration line read by a text-to-speech model, placed at the start of its scene. */
  voice?: { provider: string; model: string; voice?: string; speed?: number; style?: string; volume?: number; videoVolume?: number };
  /** Background music for the whole story (an uploaded audio file), looped and faded out at the end. */
  music?: { path: string; volume?: number };
  refs?: string[];
  label?: string;
  callbackUrl?: string;
}

/** Turns a storyboard into one batch: scene jobs, a join job, and a subtitle job that waits for both. */
export function composeStory(req: RenderRequest, chars: CharacterLibrary, durationsOf: (stage: StageSpec) => number[] | undefined, voiceModel?: ModelInfo) {
  const scenes = (req.scenes ?? []).filter((s) => str(s?.image) || str(s?.video));
  if (!scenes.length) throw new Error('Storyboard chưa có cảnh nào');
  if (scenes.length > MAX_SCENES) throw new Error(`Tối đa ${MAX_SCENES} cảnh`);
  if (!req.video) throw new Error('Thiếu cấu hình bước tạo video (video)');
  const mode = req.mode === 'chain' || req.mode === 'video' ? req.mode : 'imageToVideo';
  if (mode === 'imageToVideo' && !req.image) throw new Error('Thiếu cấu hình bước tạo ảnh (image)');
  const allowed = durationsOf(req.video);
  // "||" separates the image and video prompt in a batch line, so it must not appear inside a prompt.
  const clean = (s: unknown) => str(s).replace(/\|\|/g, '|');
  const lines = scenes.map((s) => {
    const sec = `[${snapSeconds(Number(s.seconds) || 8, allowed)}s]`;
    const img = clean(s.image) || clean(s.video);
    const vid = clean(s.video) || img;
    if (mode === 'imageToVideo') return `${img} || ${vid} ${sec}`;
    if (mode === 'chain') return `${vid} ${sec}`;
    return `${img} ${vid} ${sec}`;
  });
  const composed = composeBatch(
    {
      prompts: lines,
      mode: mode === 'video' ? 'single' : mode,
      target: 'video',
      image: mode === 'imageToVideo' ? req.image : undefined,
      video: req.video,
      refs: req.refs,
      concat: scenes.length > 1,
      label: req.label || req.title || 'Story Machine',
      callbackUrl: req.callbackUrl,
    },
    chars,
  );
  const texts = scenes.map((s) => str(s.text));
  if (req.subtitles?.enabled !== false && texts.some(Boolean)) {
    const videos = composed.jobs.filter((j) => j.kind === 'video');
    const join = composed.jobs.find((j) => j.kind === 'tool');
    const first = composed.jobs[0];
    composed.jobs.push({
      batchId: composed.batchId,
      label: first.label,
      callbackUrl: first.callbackUrl,
      tempId: `t${composed.jobs.length}`,
      provider: 'local',
      model: 'subtitles',
      kind: 'tool',
      tool: { op: 'subtitles', cues: texts, fontSize: req.subtitles?.fontSize },
      prompt: `Chèn phụ đề ${texts.length} dòng`,
      params: {},
      refs: [],
      deps: [...(join ? [join] : []), ...videos].map((j) => ({ jobId: j.tempId, use: 'input' as const })),
      characters: [],
      index: lines.length + 1,
    });
  }
  if (req.voice || req.music?.path) addSound(req, composed, texts, voiceModel);
  return composed;
}

const clampVol = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(2, Number(v))) : d);

/** Voice-over jobs (one per scene with a narration line) and the final mix over the finished video. */
function addSound(req: RenderRequest, composed: { batchId: string; jobs: (JobInput & { tempId?: string })[] }, texts: string[], voiceModel?: ModelInfo) {
  const first = composed.jobs[0];
  let index = Math.max(...composed.jobs.map((j) => j.index)) + 1;
  const base = { batchId: composed.batchId, label: first.label, callbackUrl: first.callbackUrl, refs: [], characters: [] };
  const videos = composed.jobs.filter((j) => j.kind === 'video');
  // The finished picture: subtitled video, else the joined one, else the only scene.
  const tools = composed.jobs.filter((j) => j.kind === 'tool');
  const main = tools[tools.length - 1] ?? videos[0];
  const voiceAt: number[] = [];
  const voices: typeof composed.jobs = [];
  if (req.voice) {
    if (!voiceModel || voiceModel.kind !== 'audio') throw new Error('Model giọng đọc không hợp lệ');
    if (req.voice.voice && voiceModel.voices?.length && !voiceModel.voices.includes(req.voice.voice)) throw new Error(`Giọng "${req.voice.voice}" không có trong ${voiceModel.label}`);
    const params = {
      voice: req.voice.voice || voiceModel.voices?.[0],
      ...(voiceModel.speeds && req.voice.speed && req.voice.speed !== 1 ? { speed: Math.max(0.25, Math.min(4, Number(req.voice.speed))) } : {}),
      ...(voiceModel.supportsStyle && req.voice.style?.trim() ? { style: req.voice.style.trim().slice(0, 500) } : {}),
    };
    texts.forEach((t, i) => {
      if (!t) return;
      voiceAt.push(i);
      voices.push({ ...base, tempId: `voice${i}`, provider: req.voice!.provider, model: voiceModel.id, kind: 'audio', prompt: t.slice(0, voiceModel.maxChars ?? 4000), params, deps: [], index: index++ });
    });
    if (!voices.length) throw new Error('Không cảnh nào có lời dẫn để đọc');
  }
  composed.jobs.push(...voices);
  composed.jobs.push({
    ...base,
    tempId: 'mix',
    provider: 'local',
    model: 'storyMix',
    kind: 'tool',
    tool: {
      op: 'storyMix',
      storyMix: {
        music: !!req.music?.path,
        scenes: videos.length,
        voiceAt,
        videoVolume: clampVol(req.voice?.videoVolume, voices.length ? 0.3 : 1),
        voiceVolume: clampVol(req.voice?.volume, 1),
        musicVolume: clampVol(req.music?.volume, 0.25),
      },
    },
    prompt: [voices.length ? `Lồng tiếng ${voices.length} cảnh` : '', req.music?.path ? 'nhạc nền' : ''].filter(Boolean).join(' + '),
    params: {},
    inputs: req.music?.path ? [req.music.path] : [],
    deps: [main, ...videos, ...voices].map((j) => ({ jobId: j.tempId!, use: 'input' as const })),
    index,
  });
}
