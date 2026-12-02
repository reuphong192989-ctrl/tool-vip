/**
 * Where to cut a video (pure: used by the server and the Tools page for the preview count).
 * Times are written "75", "1:15", "1:15.5" or "0:01:15".
 */

export type SliceMode = 'every' | 'parts' | 'random' | 'timestamps' | 'ranges';

export interface SliceSpec {
  mode: SliceMode;
  /** every: segment length, seconds. */
  everySeconds?: number;
  /** parts: how many equal parts. random: how many clips. */
  count?: number;
  /** random: clip length range, seconds. */
  minSeconds?: number;
  maxSeconds?: number;
  /** timestamps: cut points ("0:05, 0:12.5"). ranges: "0:03-0:08, 1:00-1:10". */
  text?: string;
  /** random: same seed → same clips. */
  seed?: number;
}

export function parseTime(s: string): number | null {
  const t = s.trim();
  if (!/^\d+(?::\d{1,2}){0,2}(?:[.,]\d+)?$/.test(t)) return null;
  const [main, frac = ''] = t.replace(',', '.').split('.');
  const parts = main.split(':').map(Number);
  const sec = parts.reduce((a, p) => a * 60 + p, 0);
  return sec + (frac ? Number(`0.${frac}`) : 0);
}

/** Small deterministic PRNG (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** [start, end] pieces for a video `duration` seconds long. Throws an Error with a user-facing message. */
export function sliceRanges(spec: SliceSpec, duration: number): [number, number][] {
  const D = Math.max(0, duration);
  if (!(D > 0.1)) throw new Error('Video quá ngắn');
  const r2 = (n: number) => Math.round(n * 1000) / 1000;
  const out: [number, number][] = [];
  switch (spec.mode) {
    case 'every': {
      const e = Math.max(0.5, spec.everySeconds ?? 8);
      for (let t = 0; t < D - 0.05; t += e) out.push([r2(t), r2(Math.min(D, t + e))]);
      break;
    }
    case 'parts': {
      const n = Math.max(1, Math.min(500, Math.round(spec.count ?? 2)));
      for (let i = 0; i < n; i++) out.push([r2((i * D) / n), r2(((i + 1) * D) / n)]);
      break;
    }
    case 'random': {
      const n = Math.max(1, Math.min(500, Math.round(spec.count ?? 5)));
      const lo = Math.max(0.3, Math.min(spec.minSeconds ?? 2, D));
      const hi = Math.max(lo, Math.min(spec.maxSeconds ?? 5, D));
      const rand = rng(spec.seed ?? 1);
      for (let i = 0; i < n; i++) {
        const len = lo + (hi - lo) * rand();
        const start = (D - len) * rand();
        out.push([r2(start), r2(start + len)]);
      }
      out.sort((a, b) => a[0] - b[0]);
      break;
    }
    case 'timestamps': {
      const points = (spec.text ?? '')
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map((s) => {
          const v = parseTime(s);
          if (v === null) throw new Error(`Mốc thời gian không hợp lệ: "${s}"`);
          return v;
        })
        .filter((v) => v > 0.05 && v < D - 0.05)
        .sort((a, b) => a - b);
      if (!points.length) throw new Error('Chưa có mốc cắt nào nằm trong video');
      const edges = [0, ...new Set(points), D];
      for (let i = 0; i + 1 < edges.length; i++) out.push([r2(edges[i]), r2(edges[i + 1])]);
      break;
    }
    case 'ranges': {
      for (const item of (spec.text ?? '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)) {
        const m = item.match(/^(.+?)\s*(?:-|–|→|to)\s*(.+)$/);
        const a = m ? parseTime(m[1]) : null;
        const b = m ? parseTime(m[2]) : null;
        if (a === null || b === null || !(b > a)) throw new Error(`Khoảng không hợp lệ: "${item}" (viết dạng 0:03-0:08)`);
        if (a >= D) throw new Error(`Khoảng "${item}" bắt đầu sau khi video kết thúc (${D.toFixed(1)} giây)`);
        out.push([r2(a), r2(Math.min(b, D))]);
      }
      if (!out.length) throw new Error('Chưa có khoảng nào');
      break;
    }
    default:
      throw new Error('Kiểu cắt không hợp lệ');
  }
  if (out.length > 500) throw new Error(`Quá nhiều đoạn (${out.length}), tối đa 500`);
  return out;
}
