import type { JobInput, ModelInfo } from './types.ts';

/**
 * Voice Studio: text → one speech job per line (in the queue, with the provider's keys and limits), then an
 * optional join job that puts them end to end and writes a matching .srt. Pure: the page imports it too.
 */
export interface VoiceRequest {
  provider: string;
  model: string;
  /** Text; one line per clip (see `split`). Ignored when `lines` is given. */
  text?: string;
  lines?: string[];
  /** line: each non-empty line is one clip. sentence: also cut lines into sentences. */
  split?: 'line' | 'sentence';
  voice?: string;
  speed?: number;
  style?: string;
  /** Join the clips into one mp3 + .srt (default true when there is more than one line). */
  join?: boolean;
  /** Silence between joined clips, seconds. */
  gap?: number;
  label?: string;
  callbackUrl?: string;
}

export const MAX_VOICE_LINES = 500;

/** Sentences end with . ! ? … (also Vietnamese text), keeping the punctuation; quotes / brackets stay with their sentence. */
export function splitSentences(text: string): string[] {
  return (text.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

/** Cuts text longer than `max` at sentence ends, then at commas, then at spaces. */
export function chunkText(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let cur = '';
  const push = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = '';
  };
  for (const s of splitSentences(text)) {
    if (s.length > max) {
      push();
      let rest = s;
      while (rest.length > max) {
        let cut = rest.lastIndexOf(',', max);
        if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
        if (cut < 1) cut = max;
        out.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1);
      }
      cur = rest;
    } else if ((cur + ' ' + s).trim().length > max) {
      push();
      cur = s;
    } else cur = `${cur} ${s}`;
  }
  push();
  return out;
}

export function voiceLines(req: VoiceRequest, maxChars = 4000): string[] {
  const base = Array.isArray(req.lines) ? req.lines.map(String) : String(req.text ?? '').replace(/\r/g, '').split('\n');
  return base
    .map((l) => l.trim())
    .filter(Boolean)
    .flatMap((l) => (req.split === 'sentence' ? splitSentences(l) : [l]))
    .flatMap((l) => chunkText(l, maxChars));
}

/** Builds the jobs. Throws an Error with a user-facing message when the request cannot run. */
export function composeVoice(req: VoiceRequest, model: ModelInfo, batchId: string) {
  if (model.kind !== 'audio') throw new Error(`${model.id} không phải model giọng đọc`);
  const lines = voiceLines(req, model.maxChars ?? 4000);
  if (!lines.length) throw new Error('Chưa có nội dung để đọc');
  if (lines.length > MAX_VOICE_LINES) throw new Error(`Tối đa ${MAX_VOICE_LINES} đoạn mỗi lần (đang có ${lines.length})`);
  if (req.voice && model.voices?.length && !model.voices.includes(req.voice)) throw new Error(`Giọng "${req.voice}" không có trong ${model.label}`);
  const speed = req.speed === undefined ? undefined : Number(req.speed);
  if (speed !== undefined && !(speed >= 0.25 && speed <= 4)) throw new Error('Tốc độ phải từ 0.25 đến 4');
  const label = req.label || 'Voice Studio';
  const params = {
    voice: req.voice || model.voices?.[0],
    ...(model.speeds && speed && speed !== 1 ? { speed } : {}),
    ...(model.supportsStyle && req.style?.trim() ? { style: req.style.trim().slice(0, 500) } : {}),
  };
  const jobs: (JobInput & { tempId?: string })[] = lines.map((line, i) => ({
    tempId: `v${i}`,
    provider: req.provider,
    model: model.id,
    kind: 'audio',
    prompt: line,
    params,
    refs: [],
    deps: [],
    characters: [],
    batchId,
    index: i,
    label,
    callbackUrl: req.callbackUrl,
  }));
  if (lines.length > 1 && req.join !== false) {
    jobs.push({
      provider: 'local',
      model: 'audioJoin',
      kind: 'tool',
      tool: { op: 'audioJoin', gap: Math.max(0, Math.min(10, Number(req.gap ?? 0.3) || 0)), cues: lines },
      prompt: `Ghép ${lines.length} đoạn giọng đọc`,
      params: {},
      refs: [],
      deps: lines.map((_, i) => ({ jobId: `v${i}`, use: 'input' as const })),
      characters: [],
      batchId,
      index: lines.length,
      label,
      callbackUrl: req.callbackUrl,
    });
  }
  return { batchId, jobs, lines };
}
