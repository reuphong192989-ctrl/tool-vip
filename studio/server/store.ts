import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ProviderSettings, Settings } from './types.ts';

export const DATA_DIR = path.resolve(process.env.STUDIO_DATA_DIR ?? path.join(os.homedir(), 'VIP Studio'));

export const dirs = {
  data: DATA_DIR,
  uploads: path.join(DATA_DIR, 'uploads'),
  characters: path.join(DATA_DIR, 'characters'),
  tmp: path.join(DATA_DIR, 'tmp'),
  state: path.join(DATA_DIR, 'state'),
};

for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });

/** Write JSON atomically so a crash mid-write never corrupts state. */
export async function writeJsonAtomic(file: string, value: unknown, mode = 0o600) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(value, null, 2), { mode });
  await fsp.rename(tmp, file);
}

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** Debounced persistence: many updates per second become one disk write. */
export function debouncedWriter(file: string, getValue: () => unknown, delayMs = 400) {
  let timer: NodeJS.Timeout | null = null;
  let writing: Promise<void> = Promise.resolve();
  const flush = () => {
    timer = null;
    writing = writing.then(() => writeJsonAtomic(file, getValue())).catch((e) => console.error('[store] write failed', file, e));
    return writing;
  };
  return {
    schedule() {
      if (!timer) timer = setTimeout(flush, delayMs);
    },
    async flushNow() {
      if (timer) clearTimeout(timer);
      await flush();
    },
  };
}

export function defaultProviderSettings(overrides: Partial<ProviderSettings> = {}): ProviderSettings {
  return {
    enabled: true,
    credentials: [],
    concurrency: 4,
    perCredential: 2,
    startGapMs: 1500,
    maxAttempts: 4,
    extraModels: [],
    ...overrides,
  };
}

const SETTINGS_FILE = path.join(dirs.state, 'settings.json');

export function loadSettings(providerIds: string[]): Settings {
  const s = readJson<Partial<Settings>>(SETTINGS_FILE, {});
  const settings: Settings = {
    apiKey: s.apiKey || `vs_${crypto.randomBytes(24).toString('hex')}`,
    outputDir: s.outputDir || path.join(DATA_DIR, 'output'),
    providers: {},
  };
  for (const id of providerIds) {
    settings.providers[id] = defaultProviderSettings({
      ...(id === 'local' ? { concurrency: 2, perCredential: 2, startGapMs: 0, maxAttempts: 1 } : {}),
      // One tab per site, a pause between prompts you can change, one retry.
      ...(id === 'flow-web' || id === 'meta-web' ? { concurrency: 1, perCredential: 1, startGapMs: 5000, maxAttempts: 2 } : {}),
      // Raise concurrency to the number of Chrome profiles (one Muse account each) that have the extension running.
      // Muse cut off 2 of 5 accounts after ~140 automated jobs in two days (12/2026): go slow by default. The numbers
      // are a cautious guess, not a known safe limit.
      ...(id === 'muse-web' ? { concurrency: 1, perCredential: 1, startGapMs: 5000, maxAttempts: 1, accountGapMs: 5 * 60_000, accountDailyMax: 15 } : {}),
      ...(id === 'mock' ? { concurrency: 4, perCredential: 4, startGapMs: 0, maxAttempts: 3 } : {}),
      ...s.providers?.[id],
    });
  }
  fs.mkdirSync(settings.outputDir, { recursive: true });
  return settings;
}

export async function saveSettings(settings: Settings) {
  await writeJsonAtomic(SETTINGS_FILE, settings);
}

export const STATE_FILES = {
  jobs: path.join(dirs.state, 'jobs.json'),
  characters: path.join(dirs.state, 'characters.json'),
};

/**
 * Files are referenced by a short "virtual path": `uploads/x.png`, `characters/x.png`,
 * `tmp/x.png` (under the data dir) or `output/…` (under the configurable output dir).
 */
export function resolveFile(rel: string, outputDir: string): string {
  const clean = path.posix.normalize(rel.replace(/\\/g, '/')).replace(/^\/+/, '');
  if (clean.startsWith('..')) throw new Error(`invalid path: ${rel}`);
  const [root, ...rest] = clean.split('/');
  const base = root === 'output' ? outputDir : root in dirs && root !== 'data' && root !== 'state' ? (dirs as Record<string, string>)[root] : null;
  if (!base || rest.length === 0) throw new Error(`invalid path: ${rel}`);
  const abs = path.resolve(base, ...rest);
  if (!abs.startsWith(path.resolve(base) + path.sep)) throw new Error(`invalid path: ${rel}`);
  return abs;
}

export function toVirtual(abs: string, outputDir: string): string {
  const out = path.resolve(outputDir);
  if (abs.startsWith(out + path.sep)) return 'output/' + path.relative(out, abs).split(path.sep).join('/');
  for (const [name, d] of Object.entries(dirs)) {
    if (name === 'data' || name === 'state') continue;
    if (abs.startsWith(d + path.sep)) return `${name}/` + path.relative(d, abs).split(path.sep).join('/');
  }
  throw new Error(`file outside studio dirs: ${abs}`);
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.srt': 'application/x-subrip',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
};

export const mimeOf = (file: string) => MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

export function extOf(mime: string) {
  const hit = Object.entries(MIME).find(([, m]) => m === mime);
  return hit ? hit[0] : '.bin';
}

export function slug(text: string, max = 40) {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max)
      .toLowerCase() || 'item'
  );
}

export const newId = (n = 8) => crypto.randomBytes(n).toString('base64url').slice(0, n + 2);
