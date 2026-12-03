/**
 * Preload of an account window. Gives the extension's page script (sites.js + content.js) the few `chrome.*` calls
 * it uses, backed by the desktop app instead of a Chrome extension, then runs it once the page has loaded. It runs
 * in Electron's isolated world, so the site's own scripts cannot see or call it.
 */
const { ipcRenderer } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ext = (process.argv.find((a) => a.startsWith('--vs-ext=')) || '').slice('--vs-ext='.length);
let icon = '';
try {
  icon = `data:image/png;base64,${fs.readFileSync(path.join(ext, 'icons', '32.png')).toString('base64')}`;
} catch {}

globalThis.chrome = {
  runtime: {
    lastError: undefined,
    getURL: () => icon,
    sendMessage(msg, cb) {
      ipcRenderer.invoke('vs-bridge', msg).then(
        (r) => cb && cb(r),
        (e) => cb && cb({ ok: false, error: String(e?.message || e) }),
      );
    },
  },
  storage: {
    local: {
      get: (keys) => ipcRenderer.invoke('vs-store-get', keys),
      set: (obj) => ipcRenderer.invoke('vs-store-set', obj),
    },
  },
};

window.addEventListener('DOMContentLoaded', () => {
  if (!ext) return;
  require(path.join(ext, 'sites.js'));
  require(path.join(ext, 'content.js'));
});
