import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import type { ModelInfo, ProviderAdapter, Settings } from '../types.ts';
import { geminiProvider } from './gemini.ts';
import { openaiProvider, xaiProvider } from './openai.ts';
import { localProvider } from './local.ts';
import { mockProvider } from './mock.ts';
import { flowWebProvider, metaWebProvider, museWebProvider } from './web.ts';

const PLUGIN_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'plugins');

/**
 * Built-in adapters plus your own: every file in server/providers/plugins/ (or STUDIO_PLUGIN_DIR)
 * whose default export is a ProviderAdapter is loaded at startup. See plugins/README.md.
 */
export async function loadProviders(): Promise<Map<string, ProviderAdapter>> {
  const list: ProviderAdapter[] = [geminiProvider, openaiProvider, xaiProvider, flowWebProvider, metaWebProvider, museWebProvider, localProvider, mockProvider];
  for (const dir of [PLUGIN_DIR, process.env.STUDIO_PLUGIN_DIR].filter(Boolean) as string[]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).sort()) {
      if (!/\.(ts|js|mjs)$/.test(f) || f.endsWith('.d.ts') || f.startsWith('_') || f.includes('.test.')) continue;
      try {
        const mod = await import(pathToFileURL(path.join(dir, f)).href);
        const adapter: ProviderAdapter | undefined = mod.default ?? mod.provider;
        if (!adapter?.id || typeof adapter.generate !== 'function') {
          console.warn(`[plugins] ${f}: không có default export dạng ProviderAdapter, bỏ qua`);
          continue;
        }
        const i = list.findIndex((p) => p.id === adapter.id);
        if (i >= 0) list.splice(i, 1, adapter);
        else list.push(adapter);
        console.log(`[plugins] đã nạp ${adapter.id} từ ${f}`);
      } catch (e) {
        console.error(`[plugins] lỗi nạp ${f}:`, e);
      }
    }
  }
  return new Map(list.map((p) => [p.id, p]));
}

export function modelsFor(p: ProviderAdapter, settings: Settings): ModelInfo[] {
  const extra = settings.providers[p.id]?.extraModels ?? [];
  const known = new Set(p.models.map((m) => m.id));
  return [...p.models, ...extra.filter((m) => !known.has(m.id)).map((m) => ({ id: m.id, label: `${m.id} (tự thêm)`, kind: m.kind }))];
}

export function findModel(p: ProviderAdapter, settings: Settings, id: string) {
  return modelsFor(p, settings).find((m) => m.id === id);
}
