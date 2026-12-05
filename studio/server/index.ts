import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { CharacterLibrary } from './characters.ts';
import { loadProviders } from './providers/registry.ts';
import { JobQueue } from './queue.ts';
import { bridge } from './bridge.ts';
import { debouncedWriter, dirs, loadSettings, readJson, saveSettings } from './store.ts';

const HOST = process.env.STUDIO_HOST ?? '127.0.0.1';
const PORT = Number(process.env.STUDIO_PORT ?? 8787);

const providers = await loadProviders();
const settings = loadSettings([...providers.keys()]);
// Persist right away so the generated API key survives restarts.
await saveSettings(settings);
const characters = new CharacterLibrary();
// Accounts that cannot make a kind of media (e.g. Muse video blocked in their region), remembered across restarts.
const unsupportedFile = path.join(dirs.state, 'bridge-unsupported.json');
bridge.loadUnsupported(readJson(unsupportedFile, {}));
bridge.loadUsage(readJson(path.join(dirs.state, 'bridge-usage.json'), {}));
const unsupportedWriter = debouncedWriter(unsupportedFile, () => bridge.dumpUnsupported());
const usageWriter = debouncedWriter(path.join(dirs.state, 'bridge-usage.json'), () => bridge.dumpUsage());
bridge.onUnsupportedChange = () => {
  unsupportedWriter.schedule();
  usageWriter.schedule();
};
// Per-account pace of the browser providers, from their settings (changes apply at once).
const SITE_PROVIDER = { flow: 'flow-web', meta: 'meta-web', muse: 'muse-web' } as const;
bridge.pace = (site) => {
  const ps = settings.providers[SITE_PROVIDER[site]];
  return { gapMs: ps?.accountGapMs ?? 0, perDay: ps?.accountDailyMax ?? 0 };
};
const queue = new JobQueue(providers, () => settings);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = createApp({ providers, settings, queue, characters, distDir: path.join(root, 'dist') });

const server = app.listen(PORT, HOST, () => {
  console.log(`VIP Studio: http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`);
  console.log(`Dữ liệu: ${dirs.data}`);
  console.log(`Đầu ra: ${settings.outputDir}`);
  if (process.argv.includes('--open') || process.env.STUDIO_OPEN === '1') openBrowser(`http://127.0.0.1:${PORT}`);
});

/** Opens the studio in the default browser (`npm run app`). */
function openBrowser(url: string) {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd, args as string[], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
  } catch {
    /* no browser: the address is printed above */
  }
}

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  server.close();
  await Promise.all([queue.close(), characters.flush(), unsupportedWriter.flushNow(), usageWriter.flushNow()]);
  process.exit(0);
}
process.on('SIGINT', shutdown);
// Desktop app: the window process holds our stdin open; when it goes away (even after a crash), stop too.
if (process.env.STUDIO_EXIT_WITH_STDIN === '1') {
  process.stdin.on('end', shutdown);
  process.stdin.on('error', shutdown);
  process.stdin.resume();
}
process.on('SIGTERM', shutdown);
