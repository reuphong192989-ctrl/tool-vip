/**
 * Accounts inside the desktop app: each Meta AI / Google Flow account gets its own window with its own saved
 * sign-in (a separate Electron session partition), like separate Chrome profiles. You sign in yourself in that
 * window; the app never sees or stores your password, and the sign-in data stays in that window's own storage.
 *
 * Each account window runs the same page script as the Chrome extension (studio/extension/content.js): it takes
 * prompts from the studio queue one at a time, types them into the page, clicks generate and sends the result back.
 * When the page shows a CAPTCHA or a limit message it stops, brings the window to the front and waits for you.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SITES = {
  meta: { name: 'Meta AI', url: 'https://www.meta.ai/' },
  flow: { name: 'Google Flow', url: 'https://labs.google/fx/tools/flow' },
};

module.exports = function setupAccounts({ app, BrowserWindow, ipcMain, session, getBase, getMainWindow, extDir, iconPath }) {
  const file = path.join(app.getPath('userData'), 'accounts.json');
  /** @type {{ accounts: { id: string, site: 'meta'|'flow', name: string, open?: boolean }[], store: Record<string, Record<string, unknown>> }} */
  let data = { accounts: [], store: {} };
  try {
    data = { accounts: [], store: {}, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch {}
  const save = () => fs.writeFileSync(file, JSON.stringify(data, null, 2));

  /** account id → its window */
  const windows = new Map();
  /** webContents id → account id (also for sign-in pop-ups opened from that window) */
  const owners = new Map();
  const partition = (id) => `persist:account-${id}`;
  const find = (id) => data.accounts.find((a) => a.id === id);

  function openWindow(acct, focus = true) {
    let w = windows.get(acct.id);
    if (w && !w.isDestroyed()) {
      if (focus) {
        if (w.isMinimized()) w.restore();
        w.show();
        w.focus();
      }
      return w;
    }
    w = new BrowserWindow({
      width: 1200,
      height: 850,
      show: focus,
      title: `${acct.name} · ${SITES[acct.site].name}`,
      autoHideMenuBar: true,
      icon: iconPath,
      webPreferences: {
        partition: partition(acct.id),
        preload: path.join(__dirname, 'preload-site.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false, // the preload reads the extension's page script from disk
        backgroundThrottling: false, // keep working while minimised or behind other windows
        additionalArguments: [`--vs-ext=${extDir}`],
      },
    });
    if (!focus) w.showInactive();
    windows.set(acct.id, w);
    const wcId = w.webContents.id;
    owners.set(wcId, acct.id);
    // Keep the account name in the title (pages change it).
    w.on('page-title-updated', (e) => {
      e.preventDefault();
    });
    // Sign-in pop-ups (Facebook / Instagram / Google) stay in this account's session.
    w.webContents.setWindowOpenHandler(() => ({ action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { partition: partition(acct.id) } } }));
    w.webContents.on('did-create-window', (child) => owners.set(child.webContents.id, acct.id));
    w.on('closed', () => {
      windows.delete(acct.id);
      owners.delete(wcId);
      const a = find(acct.id);
      if (a && !app.isQuitting) {
        a.open = false;
        save();
      }
    });
    acct.open = true;
    save();
    void w.loadURL(SITES[acct.site].url);
    return w;
  }

  // ---------------- talking to the studio server for the account windows ----------------
  let apiKey = '';
  async function key(refresh = false) {
    if (!apiKey || refresh) apiKey = (await (await fetch(`${getBase()}/api/settings`)).json()).apiKey;
    return apiKey;
  }
  async function api(p, init = {}, retry = true) {
    const base = getBase();
    if (!base) throw new Error('VIP Studio chưa khởi động xong');
    const r = await fetch(`${base}/api/v1${p}`, { ...init, headers: { ...(init.headers || {}), 'X-API-Key': await key() } });
    if (r.status === 401 && retry) {
      await key(true);
      return api(p, init, false);
    }
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || `VIP Studio trả lỗi ${r.status}`);
    return body;
  }
  const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };

  async function upload(acct, id, items) {
    const fd = new FormData();
    let n = 0;
    for (const it of items) {
      let blob;
      if (it.data) blob = new Blob([Buffer.from(it.data, 'base64')], { type: it.mimeType });
      else {
        // Downloaded with this account's own session, as the page itself would.
        const r = await session.fromPartition(partition(acct.id)).fetch(it.url);
        if (!r.ok) throw new Error(`Không tải được kết quả (${r.status})`);
        blob = await r.blob();
      }
      let type = blob.type;
      if (!/^(image|video)\//.test(type)) type = it.mimeType || (it.kind === 'video' ? 'video/mp4' : 'image/png');
      if (blob.type !== type) blob = new Blob([await blob.arrayBuffer()], { type });
      fd.append('files', blob, `ket-qua-${++n}.${EXT[type] || 'bin'}`);
    }
    return api(`/bridge/tasks/${id}/result`, { method: 'POST', body: fd });
  }

  const handlers = {
    poll: (acct, { site, state, message }) => {
      const q = new URLSearchParams({ site, state: state || 'idle', version: `app-${app.getVersion()}`, client: `app-${acct.id}`, label: acct.name });
      if (message) q.set('message', message);
      return api(`/bridge/poll?${q}`);
    },
    heartbeat: (acct, { id, state, message, progress }) => {
      // A CAPTCHA or limit message: bring the window to the front so you see it.
      if (state === 'blocked') openWindow(acct, true);
      return api(`/bridge/tasks/${id}/heartbeat`, json({ state, message, progress }));
    },
    fail: (_a, { id, kind, message }) => api(`/bridge/tasks/${id}/fail`, json({ kind, message })),
    release: (_a, { id }) => api(`/bridge/tasks/${id}/release`, json({})),
    result: (acct, { id, items }) => upload(acct, id, items),
    status: () => api('/bridge/status'),
  };

  const accountOf = (e) => find(owners.get(e.sender.id));
  ipcMain.handle('vs-bridge', async (e, msg) => {
    const acct = accountOf(e);
    const fn = acct && handlers[msg?.type];
    if (!fn) return { ok: false, error: 'Không phải cửa sổ tài khoản' };
    try {
      return { ok: true, data: await fn(acct, msg) };
    } catch (err) {
      return { ok: false, error: String(err?.message || err) };
    }
  });
  ipcMain.handle('vs-store-get', (e, keys) => {
    const acct = accountOf(e);
    const s = (acct && data.store[acct.id]) || {};
    // Each window runs by itself: start "running" so it picks up work without a click.
    const all = { ...s, [`run.${acct?.site}`]: s[`run.${acct?.site}`] ?? true };
    const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(all);
    return Object.fromEntries(list.filter((k) => k in all).map((k) => [k, all[k]]));
  });
  ipcMain.handle('vs-store-set', (e, obj) => {
    const acct = accountOf(e);
    if (!acct || !obj || typeof obj !== 'object') return;
    data.store[acct.id] = { ...(data.store[acct.id] || {}), ...obj };
    save();
  });

  // ---------------- managing accounts from the studio window ----------------
  const fromMain = (e) => {
    const main = getMainWindow();
    if (!main || e.sender !== main.webContents) throw new Error('Không được phép');
  };
  const view = () => data.accounts.map((a) => ({ id: a.id, site: a.site, name: a.name, open: !!windows.get(a.id) && !windows.get(a.id).isDestroyed(), client: `${a.site}:app-${a.id}` }));
  ipcMain.handle('vs-accounts-list', (e) => (fromMain(e), view()));
  ipcMain.handle('vs-accounts-add', (e, site, name) => {
    fromMain(e);
    if (!SITES[site]) throw new Error('Trang không hợp lệ');
    const acct = { id: crypto.randomBytes(6).toString('hex'), site, name: String(name || '').trim().slice(0, 40) || `${SITES[site].name} ${data.accounts.filter((a) => a.site === site).length + 1}` };
    data.accounts.push(acct);
    save();
    openWindow(acct, true);
    return view();
  });
  ipcMain.handle('vs-accounts-open', (e, id) => {
    fromMain(e);
    const a = find(id);
    if (a) openWindow(a, true);
    return view();
  });
  ipcMain.handle('vs-accounts-close', (e, id) => {
    fromMain(e);
    const w = windows.get(id);
    if (w && !w.isDestroyed()) w.close();
    return view();
  });
  ipcMain.handle('vs-accounts-rename', (e, id, name) => {
    fromMain(e);
    const a = find(id);
    if (a && String(name).trim()) {
      a.name = String(name).trim().slice(0, 40);
      save();
      const w = windows.get(id);
      if (w && !w.isDestroyed()) w.setTitle(`${a.name} · ${SITES[a.site].name}`);
    }
    return view();
  });
  ipcMain.handle('vs-accounts-remove', async (e, id) => {
    fromMain(e);
    const w = windows.get(id);
    if (w && !w.isDestroyed()) w.destroy();
    // Sign out: delete this account's saved sign-in and site data.
    await session.fromPartition(partition(id)).clearStorageData().catch(() => {});
    data.accounts = data.accounts.filter((a) => a.id !== id);
    delete data.store[id];
    save();
    return view();
  });

  return {
    /** Reopen the account windows that were open when the app was closed (in the background). */
    restore() {
      for (const a of data.accounts) if (a.open) openWindow(a, false);
    },
  };
};
