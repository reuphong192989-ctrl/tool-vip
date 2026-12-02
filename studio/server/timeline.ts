/**
 * Timeline project shared by the editor (client) and the renderer (server). Pure functions only: this file is
 * imported by the browser bundle too.
 *
 * Tracks: one video track (clips play one after another, each trimmed with in/out; still images get a length),
 * one subtitle track (absolute times), any number of audio clips (music, voice-over) placed at a start time.
 */

export interface TimelineClip {
  id: string;
  /** Virtual path of a video or image. */
  src: string;
  /** Trim start / end in the source, seconds. For an image: in = 0, out = how long it stays. */
  in: number;
  out: number;
  /** Full length of the source (images: 0 = unlimited). */
  duration: number;
  /** Volume of the clip's own sound, 0..2. */
  volume?: number;
}

export interface TimelineAudio {
  id: string;
  src: string;
  /** Position on the timeline, seconds. */
  start: number;
  /** Skip this much of the file first, seconds. */
  in?: number;
  /** Play at most this long (0/undefined = until the file or the video ends). */
  length?: number;
  volume: number;
  duration: number;
}

export interface TimelineCue {
  id: string;
  start: number;
  end: number;
  text: string;
}

export interface TimelineProject {
  clips: TimelineClip[];
  audio: TimelineAudio[];
  subtitles: TimelineCue[];
  transition: { type: 'none' | 'fade' | 'crossfade'; duration: number };
  aspectRatio: string;
  size: 720 | 1080;
  fontSize: number;
  burnSubtitles: boolean;
}

export const isImagePath = (p: string) => /\.(png|jpe?g|webp|gif)$/i.test(p);

export const clipLength = (c: TimelineClip) => Math.max(0, c.out - c.in);

/** Crossfade length actually used: never more than half of the shortest clip. */
export function effectiveCrossfade(p: Pick<TimelineProject, 'clips' | 'transition'>) {
  if (p.transition.type !== 'crossfade' || p.clips.length < 2) return 0;
  const shortest = Math.min(...p.clips.map(clipLength));
  return Math.max(0, Math.min(p.transition.duration, shortest / 2 - 0.01));
}

/** Where each clip starts on the timeline, and the total length (crossfades overlap neighbouring clips). */
export function layoutClips(p: Pick<TimelineProject, 'clips' | 'transition'>) {
  const x = effectiveCrossfade(p);
  let t = 0;
  const starts = p.clips.map((c, i) => {
    const s = t;
    t += clipLength(c) - (i < p.clips.length - 1 ? x : 0);
    return s;
  });
  return { starts, total: Math.max(0, t), overlap: x };
}

/** Split a clip at a time inside it (timeline seconds); returns the new clip list. */
export function splitClip(p: Pick<TimelineProject, 'clips' | 'transition'>, clipId: string, atTimeline: number, newId: string): TimelineClip[] {
  const { starts } = layoutClips(p);
  const i = p.clips.findIndex((c) => c.id === clipId);
  if (i < 0) return p.clips;
  const c = p.clips[i];
  const cut = c.in + (atTimeline - starts[i]);
  if (cut <= c.in + 0.1 || cut >= c.out - 0.1) return p.clips;
  return [...p.clips.slice(0, i), { ...c, out: cut }, { ...c, id: newId, in: cut }, ...p.clips.slice(i + 1)];
}

/** "Auto fit" 1: subtitle line i lasts exactly as long as clip i is on screen. Extra lines keep their length after the last clip. */
export function fitSubtitlesToClips(p: TimelineProject): TimelineCue[] {
  const { starts, total } = layoutClips(p);
  const ends = p.clips.map((_, i) => (i + 1 < starts.length ? starts[i + 1] : total));
  let t = total;
  return p.subtitles.map((c, i) => {
    if (i < p.clips.length) return { ...c, start: starts[i], end: ends[i] };
    const len = Math.max(0.5, c.end - c.start);
    const cue = { ...c, start: t, end: t + len };
    t += len;
    return cue;
  });
}

/**
 * "Auto fit" 2: clip i covers subtitle line i (from its start to the next line's start, the first from 0).
 * Video clips are trimmed (never stretched past their source); images take any length.
 */
export function fitClipsToSubtitles(p: TimelineProject): TimelineClip[] {
  const cues = [...p.subtitles].sort((a, b) => a.start - b.start);
  if (!cues.length) return p.clips;
  return p.clips.map((c, i) => {
    if (i >= cues.length) return c;
    const want = (i + 1 < cues.length ? cues[i + 1].start : cues[i].end + 0.3) - (i === 0 ? 0 : cues[i].start);
    const max = isImagePath(c.src) || !c.duration ? Infinity : c.duration - c.in;
    return { ...c, out: c.in + Math.max(0.2, Math.min(want, max)) };
  });
}

/** Checks a project before rendering; returns the first problem in plain words, or null. */
export function validateProject(p: TimelineProject): string | null {
  if (!Array.isArray(p?.clips) || !p.clips.length) return 'Timeline chưa có clip nào';
  if (p.clips.length > 300) return 'Tối đa 300 clip';
  for (const [i, c] of p.clips.entries()) {
    if (!(c.out > c.in) || c.in < 0) return `Clip ${i + 1}: điểm cắt không hợp lệ`;
    if (!isImagePath(c.src) && c.duration && c.out > c.duration + 0.05) return `Clip ${i + 1}: điểm cuối vượt quá độ dài video`;
  }
  for (const [i, a] of (p.audio ?? []).entries()) if (!(a.start >= 0) || !(a.volume >= 0)) return `Âm thanh ${i + 1}: vị trí hoặc âm lượng không hợp lệ`;
  for (const [i, s] of (p.subtitles ?? []).entries()) if (!(s.end > s.start) || s.start < 0) return `Phụ đề ${i + 1}: thời gian không hợp lệ`;
  return null;
}
