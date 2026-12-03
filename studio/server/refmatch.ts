/**
 * Keyword matching of reference files to prompt rows.
 *
 * A file called `man.jpg` is attached to every row whose prompt contains the word "man" (or `@man`).
 * Several files can share one keyword (`man.jpg`, `man_2.jpg`, `man-3.png` → keyword "man"): that is an
 * ambiguity the UI lets the user resolve; without a choice the first file (by name) is used.
 * `@man_2` names one exact file and is never ambiguous.
 * Files named like row numbers (`1.png`, `scene-3.webp`) belong to `matchRefsToRows`, not to this.
 */
export interface RefFile {
  name: string;
  path: string;
}

export interface RefMatch {
  /** 0-based prompt row. */
  row: number;
  /** The keyword that matched, as written in the file name (lower case, no accents). */
  keyword: string;
  /** All files that answer to this keyword, sorted by name. */
  candidates: RefFile[];
  /** True when the prompt named one exact file with @file_name. */
  explicit: boolean;
}

const ROW_NAME = /^(?:row|dong|scene|canh)?[\s_-]*0*\d+(?:$|[\s_.-])/i;

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

const stemOf = (name: string) => name.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '');
const words = (s: string) => fold(s).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
const naturalSort = (a: RefFile, b: RefFile) => stemOf(a.name).localeCompare(stemOf(b.name), undefined, { numeric: true, sensitivity: 'base' });
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `man`, `man_2`, `man-03` → "man". Names that are only a number are not keywords. */
export function keywordOf(name: string): string | null {
  const stem = stemOf(name);
  if (ROW_NAME.test(stem)) return null;
  const key = words(stem).replace(/\s*\d+$/, '').trim();
  return key.length >= 2 ? key : null;
}

function hasWord(haystack: string, needle: string): boolean {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escape(needle)}($|[^\\p{L}\\p{N}])`, 'u').test(haystack);
}

export function matchRefsByKeyword(prompts: string[], files: RefFile[]): RefMatch[] {
  const sorted = [...files].sort(naturalSort);
  const groups = new Map<string, RefFile[]>();
  const exact = new Map<string, RefFile>();
  for (const f of sorted) {
    const key = keywordOf(f.name);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), f]);
    exact.set(fold(stemOf(f.name)), f);
  }
  const out: RefMatch[] = [];
  prompts.forEach((prompt, row) => {
    const folded = fold(prompt);
    const spoken = words(prompt);
    const found: RefMatch[] = [];
    const taken = new Set<string>();
    // @file_name picks exactly one file.
    for (const m of folded.matchAll(/(^|[\s(,])@([\p{L}\p{N}_-]+)/gu)) {
      const f = exact.get(m[2]);
      if (!f) continue;
      const key = keywordOf(f.name)!;
      taken.add(key);
      found.push({ row, keyword: key, candidates: [f], explicit: true });
    }
    for (const [key, candidates] of groups) {
      if (taken.has(key) || !hasWord(spoken, key)) continue;
      found.push({ row, keyword: key, candidates, explicit: false });
    }
    // "old man" wins over "man" when both match.
    for (const m of found) if (!found.some((o) => o !== m && o.keyword !== m.keyword && o.keyword.length > m.keyword.length && hasWord(o.keyword, m.keyword))) out.push(m);
  });
  return out;
}

/**
 * Row → files. `choices` maps `${row}:${keyword}` to the path the user picked among the candidates;
 * otherwise the first candidate is used.
 */
export function resolveKeywordRefs(matches: RefMatch[], choices: Record<string, string> = {}): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of matches) {
    const picked = m.candidates.find((c) => c.path === choices[`${m.row}:${m.keyword}`]) ?? m.candidates[0];
    const list = (out[m.row] ??= []);
    if (!list.includes(picked.path)) list.push(picked.path);
  }
  return out;
}
