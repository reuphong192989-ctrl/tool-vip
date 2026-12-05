/**
 * Talks to VIP Studio on this computer for the page script: asks for the next prompt, reports progress, uploads
 * results. Only the studio address and its API key are stored (chrome.storage.local); no site cookies are read.
 */
const VERSION = chrome.runtime.getManifest().version;

async function config() {
  const s = await chrome.storage.local.get(['studioUrl', 'apiKey']);
  return { url: (s.studioUrl || 'http://127.0.0.1:8787').replace(/\/+$/, ''), key: s.apiKey || '' };
}

async function api(path, init = {}) {
  const c = await config();
  if (!c.key) throw new Error('Chưa nhập API key của VIP Studio: bấm biểu tượng tiện ích để nhập');
  let r;
  try {
    r = await fetch(`${c.url}/api/v1${path}`, { ...init, headers: { ...(init.headers || {}), 'X-API-Key': c.key } });
  } catch {
    throw new Error(`Không kết nối được VIP Studio ở ${c.url}: hãy mở app VIP Studio`);
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `VIP Studio trả lỗi ${r.status}`);
  return body;
}

const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function b64ToBlob(data, type) {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

/** Each item is either { data (base64), mimeType } or { url, mimeType } that the page could not read itself. */
async function upload(id, items) {
  const fd = new FormData();
  let n = 0;
  for (const it of items) {
    let blob;
    if (it.data) blob = b64ToBlob(it.data, it.mimeType);
    else {
      const r = await fetch(it.url, { credentials: 'omit' });
      if (!r.ok) throw new Error(`Không tải được kết quả (${r.status})`);
      blob = await r.blob();
    }
    let type = blob.type || it.mimeType || '';
    if (!/^(image|video)\//.test(type)) type = it.mimeType || (it.kind === 'video' ? 'video/mp4' : 'image/png');
    if (blob.type !== type) blob = new Blob([blob], { type });
    fd.append('files', blob, `ket-qua-${++n}.${EXT[type] || 'bin'}`);
  }
  return api(`/bridge/tasks/${id}/result`, { method: 'POST', body: fd });
}

const handlers = {
  poll: async ({ site, state, message, client }) => {
    let { label, account } = await chrome.storage.local.get(['label', 'account']);
    // One id per Chrome profile, kept across restarts: lets the studio remember what this account cannot do.
    if (!account) await chrome.storage.local.set({ account: (account = crypto.randomUUID().slice(0, 8)) });
    const q = new URLSearchParams({ site, state: state || 'idle', version: VERSION, client: client || 'default', label: label || 'Chrome', account });
    if (message) q.set('message', message);
    return api(`/bridge/poll?${q}`);
  },
  heartbeat: ({ id, state, message, progress }) => api(`/bridge/tasks/${id}/heartbeat`, json({ state, message, progress })),
  fail: ({ id, kind, message }) => api(`/bridge/tasks/${id}/fail`, json({ kind, message })),
  release: ({ id }) => api(`/bridge/tasks/${id}/release`, json({})),
  result: ({ id, items }) => upload(id, items),
  status: () => api('/bridge/status'),
  // A plain wait for page scripts in background tabs, whose own timers Chrome slows down.
  sleep: ({ ms }) => new Promise((r) => setTimeout(() => r(true), Math.max(0, Math.min(Number(ms) || 0, 60_000)))),
};

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const fn = handlers[msg?.type];
  if (!fn) return false;
  fn(msg)
    .then((data) => reply({ ok: true, data }))
    .catch((e) => reply({ ok: false, error: String(e?.message || e) }));
  return true;
});
