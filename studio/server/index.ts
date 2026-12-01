import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { CharacterLibrary } from './characters.ts';
import { loadProviders } from './providers/registry.ts';
import { JobQueue } from './queue.ts';
import { dirs, loadSettings, saveSettings } from './store.ts';

const HOST = process.env.STUDIO_HOST ?? '127.0.0.1';
const PORT = Number(process.env.STUDIO_PORT ?? 8787);

const providers = await loadProviders();
const settings = loadSettings([...providers.keys()]);
// Persist right away so the generated API key survives restarts.
await saveSettings(settings);
const characters = new CharacterLibrary();
const queue = new JobQueue(providers, () => settings);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = createApp({ providers, settings, queue, characters, distDir: path.join(root, 'dist') });

const server = app.listen(PORT, HOST, () => {
  console.log(`VIP Studio: http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`);
  console.log(`Dữ liệu: ${dirs.data}`);
  console.log(`Đầu ra: ${settings.outputDir}`);
});

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  server.close();
  await Promise.all([queue.close(), characters.flush()]);
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
