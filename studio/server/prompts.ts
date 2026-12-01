import type { GenParams } from './types.ts';

export interface ParsedPrompt {
  prompt: string;
  params: GenParams;
  /** @names found in the prompt (as written, without @). */
  mentions: string[];
}

const ASPECT = /^\d{1,2}:\d{1,2}$/;

/**
 * Inline tags let every line carry its own settings, overriding the batch defaults:
 *   [8s] duration · [16:9] aspect · [x3] count · [seed:42] · [720p]/[1080p]/[4k] resolution · [no: text] negative prompt
 */
export function parsePromptLine(line: string): ParsedPrompt {
  const params: GenParams = {};
  let text = line.replace(/\[([^\]]+)\]/g, (whole, raw: string) => {
    const tag = raw.trim();
    const lower = tag.toLowerCase();
    let m: RegExpMatchArray | null;
    if ((m = lower.match(/^(\d{1,3})\s*s$/))) params.durationSeconds = Number(m[1]);
    else if (ASPECT.test(lower)) params.aspectRatio = lower;
    else if ((m = lower.match(/^x\s*(\d{1,2})$/))) params.count = Number(m[1]);
    else if ((m = lower.match(/^seed\s*[:=]\s*(\d+)$/))) params.seed = Number(m[1]);
    else if ((m = lower.match(/^(480p|720p|1080p|4k)$/))) params.resolution = m[1];
    else if ((m = tag.match(/^(?:no|neg|negative)\s*:\s*(.+)$/i))) params.negativePrompt = m[1].trim();
    else return whole; // unknown bracket text is part of the prompt
    return ' ';
  });
  text = text.replace(/\s+/g, ' ').trim();
  const mentions = [...text.matchAll(/(^|[\s(,])@([\p{L}\p{N}_-]+)/gu)].map((m) => m[2]);
  return { prompt: text, params, mentions: [...new Set(mentions)] };
}

/** One prompt per line. Blank lines and lines starting with # or // are skipped. */
export function splitPrompts(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));
}

/**
 * CSV import: uses a column named prompt (or the first column). Handles quoted fields with commas/newlines.
 * Other columns (aspect, duration, seed, count) become inline tags.
 */
export function csvToPromptLines(csv: string): string[] {
  const rows = parseCsv(csv);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const hasHeader = header.includes('prompt');
  const col = (name: string) => (hasHeader ? header.indexOf(name) : -1);
  const pi = hasHeader ? col('prompt') : 0;
  const extra: [number, (v: string) => string][] = [
    [col('aspect'), (v) => `[${v}]`],
    [col('duration'), (v) => `[${v.replace(/s$/i, '')}s]`],
    [col('seed'), (v) => `[seed:${v}]`],
    [col('count'), (v) => `[x${v}]`],
  ];
  return rows
    .slice(hasHeader ? 1 : 0)
    .map((r) => {
      const p = (r[pi] ?? '').replace(/\s*\n\s*/g, ' ').trim();
      if (!p) return '';
      const tags = extra.filter(([i]) => i >= 0 && r[i]?.trim()).map(([i, f]) => f(r[i].trim()));
      return [p, ...tags].join(' ');
    })
    .filter(Boolean);
}

export function parseCsv(text: string): string[][] {
  const delim = text.split('\n', 1)[0].includes('\t') && !text.split('\n', 1)[0].includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/**
 * Match uploaded reference files to prompt rows by name: `3.png`, `03.jpg`, `row3.png`, `3_a.png`, `3-b.webp`
 * all go to row 3 (1-based). Several files may land on the same row.
 */
export function matchRefsToRows(fileNames: string[], rowCount: number): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const name of fileNames) {
    const base = name.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '');
    const m = base.match(/^(?:row|dong|scene|canh)?[\s_-]*0*(\d+)(?:$|[\s_.-])/i);
    if (!m) continue;
    const row = Number(m[1]);
    if (row < 1 || row > rowCount) continue;
    out.set(row - 1, [...(out.get(row - 1) ?? []), name]);
  }
  return out;
}
