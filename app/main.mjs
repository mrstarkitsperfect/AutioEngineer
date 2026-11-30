// AutioEngineer desktop app: Electron main process.
import { app, BrowserWindow, ipcMain, globalShortcut, screen, session, protocol, shell, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { SettingsStore } from './src/core/settings.mjs';
import { detectInstalled } from './src/core/daws.mjs';
import { scanPlugins, defaultRoots } from './src/core/plugins.mjs';
import { flUserDataCandidates, existingFlUserData, hardwareDir, pluginDatabaseDir } from './src/core/flpaths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const isSmoke = process.argv.includes('--smoke-test');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const MODES = {
  setup: { width: 560, height: 700 },
  collapsed: { width: 72, height: 72 },
  mini: { width: 420, height: 72 },
  panel: { width: 392, height: 740 },
};

const MIME = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

let store;
let overlay;
let booth;
let mode = 'setup';

function serveApp() {
  protocol.handle('app', async (req) => {
    const url = new URL(req.url);
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(here, rel));
    if (!file.startsWith(here)) return new Response('Not found', { status: 404 });
    try {
      const body = await fs.promises.readFile(file);
      return new Response(body, { headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

function clampToScreen(x, y, w, h) {
  const area = screen.getDisplayNearestPoint({ x, y }).workArea;
  return {
    x: Math.min(Math.max(x, area.x), area.x + area.width - w),
    y: Math.min(Math.max(y, area.y), area.y + area.height - h),
  };
}

function setMode(next) {
  if (!overlay || !MODES[next]) return;
  mode = next;
  const { width, height } = MODES[next];
  const s = store.get();
  const saved = s.windowPos[s.activeDaw || 'default'];
  let x;
  let y;
  if (next === 'setup') {
    const area = screen.getPrimaryDisplay().workArea;
    x = Math.round(area.x + (area.width - width) / 2);
    y = Math.round(area.y + (area.height - height) / 2);
  } else if (saved) {
    ({ x, y } = saved);
  } else {
    const area = screen.getPrimaryDisplay().workArea;
    x = area.x + area.width - width - 24;
    y = area.y + 120;
  }
  const pos = clampToScreen(x, y, width, height);
  overlay.setBounds({ x: pos.x, y: pos.y, width, height });
  overlay.webContents.send('win:mode', next);
}

// Windows drops "always on top" when another app (like FL Studio) takes focus or
// goes full screen. Use the highest level and re-assert it whenever we lose focus.
function keepOnTop(win) {
  const lift = () => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    win.setAlwaysOnTop(true, 'screen-saver');
    if (!win.isFocused()) win.moveTop();
  };
  lift();
  win.on('blur', lift);
  win.on('show', lift);
  const timer = setInterval(lift, 1500);
  win.on('closed', () => clearInterval(timer));
}

function createOverlay() {
  overlay = new BrowserWindow({
    ...MODES.setup,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    hasShadow: false,
    skipTaskbar: false,
    title: 'AutioEngineer',
    backgroundColor: '#00000000',
    show: !isSmoke,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  keepOnTop(overlay);
  overlay.setVisibleOnAllWorkspaces?.(true);
  overlay.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  overlay.loadURL('app://ae/renderer/overlay.html');
  overlay.on('closed', () => {
    overlay = null;
    if (booth) booth.close();
  });
}

function openBooth() {
  if (booth) {
    booth.focus();
    return;
  }
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const target = displays.find((d) => d.id !== primary.id) || primary;
  booth = new BrowserWindow({
    x: target.bounds.x + 40,
    y: target.bounds.y + 40,
    width: 1100,
    height: 700,
    title: 'AutioEngineer Booth',
    backgroundColor: '#05060a',
    autoHideMenuBar: true,
    fullscreen: target.id !== primary.id,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  booth.loadURL('app://ae/renderer/booth.html');
  booth.on('closed', () => {
    booth = null;
    overlay?.webContents.send('booth:closed');
  });
}

function registerHotkeys() {
  const keys = {
    'CommandOrControl+Alt+A': 'toggle',
    'CommandOrControl+Alt+G': 'go',
    'CommandOrControl+Alt+R': 'redo',
    'CommandOrControl+Alt+S': 'stop',
  };
  const failed = [];
  for (const [accel, action] of Object.entries(keys)) {
    const ok = globalShortcut.register(accel, () => overlay?.webContents.send('hotkey', action));
    if (!ok) failed.push(accel);
  }
  return { keys, failed };
}

function scriptSource() {
  const candidates = [path.join(process.resourcesPath || '', 'fl-script', 'AutioEngineer'), path.join(here, '..', 'fl-script', 'AutioEngineer')];
  return candidates.find((c) => fs.existsSync(path.join(c, 'device_AutioEngineer.py')));
}

// Every FL Studio user data folder on this computer (see src/core/flpaths.mjs).
function flUserDataDirs() {
  const candidates = flUserDataCandidates({
    path,
    home: os.homedir(),
    documents: app.getPath('documents'),
    env: process.env,
    chosen: store.get().flUserDataDir,
  });
  return { candidates, found: existingFlUserData({ fs, path, candidates }) };
}

function installScript() {
  const src = scriptSource();
  if (!src) return { ok: false, error: 'Could not find the FL Studio script inside the app.' };
  const { candidates, found } = flUserDataDirs();
  if (!found.length) {
    return { ok: false, needsFolder: true, error: `Couldn't find FL Studio's user data folder (looked in ${candidates.join(', ')}). In FL, check Options > File > User data folder, then click "Pick FL's folder".` };
  }
  const paths = [];
  for (const dir of found) {
    const dest = path.join(hardwareDir(path, dir), 'AutioEngineer');
    fs.mkdirSync(dest, { recursive: true });
    fs.copyFileSync(path.join(src, 'device_AutioEngineer.py'), path.join(dest, 'device_AutioEngineer.py'));
    paths.push(dest);
  }
  return { ok: true, paths };
}

function wireIpc() {
  ipcMain.handle('settings:get', () => store.get());
  ipcMain.handle('settings:set', (_e, patch) => store.set(patch));
  ipcMain.handle('daws:detect', () => detectInstalled({ fs, path, platform: process.platform }));
  ipcMain.handle('app:info', () => ({ platform: process.platform, version: app.getVersion(), hotkeys: hotkeyInfo }));
  ipcMain.handle('plugins:last', () => {
    try {
      return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'plugins.json'), 'utf8'));
    } catch {
      return null;
    }
  });
  ipcMain.handle('plugins:scan', async (e) => {
    const s = store.get();
    const result = await scanPlugins({
      roots: { ...defaultRoots(process.platform, os.homedir(), app.getPath('documents')), flDatabase: flUserDataDirs().found.map((d) => pluginDatabaseDir(path, d)) },
      daw: s.activeDaw || 'fl',
      disabled: s.disabledPlugins,
      onProgress: (p) => e.sender.send('plugins:progress', p),
    });
    fs.writeFileSync(path.join(app.getPath('userData'), 'plugins.json'), JSON.stringify(result));
    return result;
  });
  ipcMain.handle('fl:installScript', () => installScript());
  ipcMain.handle('fl:pickUserData', async () => {
    const res = await dialog.showOpenDialog(overlay, {
      title: "Pick FL Studio's User data folder (FL: Options > File > User data folder)",
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
    store.set({ flUserDataDir: res.filePaths[0] });
    return installScript();
  });
  ipcMain.handle('fl:openScriptFolder', () => {
    const { found } = flUserDataDirs();
    return shell.openPath(found[0] ? hardwareDir(path, found[0]) : os.homedir());
  });
  ipcMain.on('win:mode', (_e, next) => setMode(next));
  ipcMain.on('win:move', (_e, { dx, dy }) => {
    if (!overlay) return;
    const [x, y] = overlay.getPosition();
    overlay.setPosition(Math.round(x + dx), Math.round(y + dy));
  });
  ipcMain.on('win:moved', () => {
    if (!overlay || mode === 'setup') return;
    const [x, y] = overlay.getPosition();
    const s = store.get();
    store.set({ windowPos: { [s.activeDaw || 'default']: { x, y } } });
  });
  ipcMain.on('booth:open', () => openBooth());
  ipcMain.on('booth:close', () => booth?.close());
  ipcMain.on('booth:state', (_e, state) => booth?.webContents.send('booth:state', state));
  ipcMain.on('booth:ready', () => overlay?.webContents.send('booth:ready'));
  ipcMain.on('booth:action', (_e, action) => overlay?.webContents.send('hotkey', action));
  ipcMain.on('app:quit', () => app.quit());
}

let hotkeyInfo = { keys: {}, failed: [] };

app.whenReady().then(async () => {
  store = new SettingsStore(app.getPath('userData'));
  serveApp();
  const allow = new Set(['midi', 'midiSysex']);
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allow.has(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allow.has(perm));
  wireIpc();
  createOverlay();
  hotkeyInfo = registerHotkeys();
  overlay.webContents.once('did-finish-load', () => setMode(store.get().setupDone ? 'collapsed' : 'setup'));
  if (isSmoke) {
    overlay.webContents.once('did-finish-load', async () => {
      let ok = false;
      for (let i = 0; i < 50 && !ok; i++) {
        ok = await overlay.webContents.executeJavaScript('Boolean(window.__aeReady && window.ae && !window.ae.dev)');
        if (!ok) await new Promise((r) => setTimeout(r, 100));
      }
      console.log(`SMOKE ${ok ? 'OK' : 'FAIL'}`);
      app.exit(ok ? 0 : 1);
    });
  }
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
