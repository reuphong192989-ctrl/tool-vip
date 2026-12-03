/**
 * VIP Studio desktop shell: starts the studio server (the same one `npm start` runs) as a child process on a free
 * local port, then shows its web interface in a window. Data stays in the usual data folder (~/VIP Studio or
 * STUDIO_DATA_DIR), so the desktop app and `npm start` share settings, queue and outputs.
 */
const { app, BrowserWindow, shell, dialog, ipcMain, session } = require('electron');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');

const studioDir = app.isPackaged ? path.join(process.resourcesPath, 'studio') : path.join(__dirname, '..');
let server = null;
let win = null;
let log = '';
let base = '';

const accounts = require('./accounts.cjs')({
  app,
  BrowserWindow,
  ipcMain,
  session,
  getBase: () => base,
  getMainWindow: () => win,
  extDir: path.join(studioDir, 'extension'),
  iconPath: path.join(__dirname, 'logo.png'),
});

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

/** Prefers 8787 (the address the Chrome extension uses by default), else any free port. */
function freePort(want = 8787) {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', (e) => (want ? freePort(0).then(resolve, reject) : reject(e)));
    s.listen(want, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/** Apps started from the Dock / Start menu do not get the shell's PATH: add the usual places for ffmpeg. */
function pathWithTools() {
  const extra = process.platform === 'win32' ? [] : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
  return [process.env.PATH ?? '', ...extra].filter(Boolean).join(path.delimiter);
}

function showError(message) {
  if (!win) return;
  const js = `document.getElementById('msg').textContent = ${JSON.stringify(message)};document.getElementById('log').textContent = ${JSON.stringify(log.slice(-6000))};`;
  win.webContents.executeJavaScript(js).catch(() => {});
}

async function startServer() {
  const port = Number(process.env.STUDIO_PORT) || (await freePort());
  server = spawn(process.execPath, ['--import', 'tsx', path.join('server', 'index.ts')], {
    cwd: studioDir,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', STUDIO_EXIT_WITH_STDIN: '1', STUDIO_PORT: String(port), STUDIO_HOST: process.env.STUDIO_HOST ?? '127.0.0.1', PATH: pathWithTools() },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  return new Promise((resolve, reject) => {
    const onData = (chunk) => {
      log += chunk.toString();
      if (/VIP Studio: http/.test(log)) resolve(`http://127.0.0.1:${port}`);
    };
    server.stdout.on('data', onData);
    server.stderr.on('data', onData);
    server.on('error', reject);
    server.on('exit', (code) => {
      server = null;
      reject(new Error(`Server dừng (mã ${code})`));
      if (win && !app.isQuitting) showError('Server VIP Studio đã dừng. Chi tiết bên dưới; khởi động lại app để thử lại.');
    });
  });
}

async function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'VIP Studio',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'logo.png'),
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload-main.cjs') },
  });
  // Closing the studio window quits the app, account windows included (they reopen next time).
  win.on('closed', () => {
    win = null;
    app.quit();
  });
  // Links to other sites open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith('http://127.0.0.1')) void shell.openExternal(url);
    return { action: url.startsWith('http://127.0.0.1') ? 'allow' : 'deny' };
  });
  await win.loadFile(path.join(__dirname, 'loading.html'));
  try {
    const url = await startServer();
    base = url;
    if (win) await win.loadURL(url);
    accounts.restore();
  } catch (e) {
    showError(`Không khởi động được server: ${e.message}`);
  }
}

app.whenReady().then(createWindow);

app.on('before-quit', () => {
  app.isQuitting = true;
  if (server) server.kill('SIGTERM');
});

app.on('window-all-closed', () => app.quit());
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => app.quit());

process.on('uncaughtException', (e) => {
  dialog.showErrorBox('VIP Studio', String(e?.stack ?? e));
});
