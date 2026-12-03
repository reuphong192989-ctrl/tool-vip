import { bridge, type Site } from '../bridge.ts';
import type { ModelInfo, ProviderAdapter } from '../types.ts';

/**
 * Google Flow and Meta AI through the user's own signed-in Chrome tab and the VIP Studio extension
 * (studio/extension). Generation uses the user's account and its limits; the server only hands out prompts and
 * receives the files. Aspect ratio, model and length are whatever is selected on the page itself.
 */
function webProvider(site: Site, id: string, label: string, models: ModelInfo[]): ProviderAdapter {
  return {
    id,
    label,
    needsCredential: false,
    models,
    generate: (req, ctx) => bridge.run(site, req, ctx),
  };
}

export const flowWebProvider = webProvider('flow', 'flow-web', 'Google Flow (tài khoản của bạn, qua Chrome)', [
  { id: 'flow-image', label: 'Flow · ảnh', kind: 'image', maxRefs: 3 },
  { id: 'flow-video', label: 'Flow · video', kind: 'video', supportsFirstFrame: true, maxRefs: 3 },
]);

/**
 * Muse (muse.ai) is a chat agent, not an image endpoint: the extension asks it in the chat to make the picture or clip
 * and takes the file it posts back. Slower and less predictable than Flow/Meta, and it spends the account's Muse tokens.
 */
export const museWebProvider = webProvider('muse', 'muse-web', 'Muse (tài khoản của bạn, qua Chrome · thử nghiệm)', [
  { id: 'muse-image', label: 'Muse · ảnh', kind: 'image', maxRefs: 3 },
  { id: 'muse-video', label: 'Muse · video', kind: 'video', supportsFirstFrame: true, maxRefs: 3 },
]);

export const metaWebProvider = webProvider('meta', 'meta-web', 'Meta AI (tài khoản của bạn, qua Chrome)', [
  { id: 'meta-image', label: 'Meta · ảnh', kind: 'image', maxRefs: 1 },
  { id: 'meta-video', label: 'Meta · video', kind: 'video', supportsFirstFrame: true, maxRefs: 1 },
]);
