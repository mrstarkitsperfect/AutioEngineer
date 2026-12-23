// AutioEngineer desktop app: Electron main process.
import { app, BrowserWindow, ipcMain, globalShortcut, screen, session, protocol, shell, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { SettingsStore } from './src/core/settings.mjs';
import { detectInstalled } from './src/core/daws.mjs';
import { scanPlugins, defaultRoots } from './src/core/plugins.mjs';
import { flUserDataCandidates, existingFlUserData, hardwareDir, pluginDatabaseDir } from './src/core/flpaths.mjs';
import { testAll, applyTests, testable, cacheKey } from './src/core/plugintest.mjs';
import { BridgeLink } from './src/core/bridgelink.mjs';
import { Autio } from './src/core/autio/autio.mjs';
import { Ears } from './src/core/hearing/ears.mjs';
import { VoiceHub } from './src/core/voice/hub.mjs';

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
const bridgeLink = new BridgeLink();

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

// ---- native parts (bridge/ folder, built by CI) -----------------------------
// Packaged: resources/native. From the code: AE_NATIVE_BUILD or bridge/build.
function nativeDirs() {
  return [path.join(process.resourcesPath || '', 'native'), process.env.AE_NATIVE_BUILD, path.join(here, '..', 'bridge', 'build')].filter(Boolean);
}

function findNative(name) {
  for (const root of nativeDirs()) {
    const hit = searchDir(root, name, 0);
    if (hit) return hit;
  }
  return null;
}

function searchDir(dir, name, depth) {
  if (depth > 5 || !fs.existsSync(dir)) return null;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const e of entries) if (e.name === name) return path.join(dir, e.name);
  for (const e of entries) {
    if (e.isDirectory() && !e.name.endsWith('.vst3') && e.name !== '_deps') {
      const hit = searchDir(path.join(dir, e.name), name, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

const LOADER = process.platform === 'win32' ? 'AETestLoader.exe' : 'AETestLoader';
const BRIDGE_BUNDLE = 'AutioEngineer Bridge.vst3';

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
const userFile = (name) => path.join(app.getPath('userData'), name);

// Where VST3 plugins go. The system folder needs admin rights on Windows, so fall
// back to the per-user VST3 folder (FL needs it added once under Manage plugins).
function vst3Targets() {
  if (process.platform === 'win32') {
    const common = process.env.CommonProgramFiles || 'C:\\Program Files\\Common Files';
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return [{ dir: path.join(common, 'VST3'), system: true }, { dir: path.join(local, 'Programs', 'Common', 'VST3'), system: false }];
  }
  if (process.platform === 'darwin') return [{ dir: path.join(os.homedir(), 'Library', 'Audio', 'Plug-Ins', 'VST3'), system: false }];
  return [{ dir: path.join(os.homedir(), '.vst3'), system: false }];
}

function copyBundle(src, dir) {
  const dest = path.join(dir, BRIDGE_BUNDLE);
  fs.mkdirSync(dir, { recursive: true });
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true });
  return dest;
}

// Windows: Common Files\VST3 needs admin rights. Ask once (UAC prompt) and copy with robocopy.
// Resolves { ok, dest } or { ok: false, declined } (declined: the admin prompt was refused).
function copyBundleElevated(src, dir) {
  const dest = path.join(dir, BRIDGE_BUNDLE);
  const q = (s) => `'"${s.replace(/'/g, "''")}"'`;
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `try { $p = Start-Process -FilePath robocopy.exe -ArgumentList @(${q(src)}, ${q(dest)}, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS') -Verb RunAs -WindowStyle Hidden -Wait -PassThru } catch { exit 99 }`,
    'exit $p.ExitCode',
  ].join('; ');
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true }, (err) => {
      // 99: the admin prompt was refused. robocopy: exit codes below 8 mean the copy worked.
      const code = err ? (typeof err.code === 'number' ? err.code : 98) : 0;
      if (code === 99) return resolve({ ok: false, declined: true });
      resolve(code < 8 && sameBinary(src, dest) ? { ok: true, dest } : { ok: false, declined: false });
    });
  });
}

// True when the installed Bridge is the one this app ships (so a failed copy can't pass as new).
function sameBinary(srcBundle, destBundle) {
  const rel = path.join('Contents', 'x86_64-win', BRIDGE_BUNDLE);
  try {
    const a = fs.statSync(path.join(srcBundle, rel));
    const b = fs.statSync(path.join(destBundle, rel));
    return a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) < 2000;
  } catch {
    return false;
  }
}

async function installBridge() {
  const src = findNative(BRIDGE_BUNDLE);
  if (!src) return { ok: false, error: 'This copy of the app does not include the Bridge plugin. Use the build from the pull request.' };
  const errors = [];
  for (const target of vst3Targets()) {
    try {
      const dest = copyBundle(src, target.dir);
      return { ok: true, path: dest, system: target.system, folder: target.dir };
    } catch (err) {
      // In Program Files, EPERM/EACCES means "needs admin". It also hits an existing Bridge
      // folder there, so try the elevated copy before blaming a DAW for holding the file.
      if (target.system && process.platform === 'win32' && (err.code === 'EPERM' || err.code === 'EACCES')) {
        // FL Studio only reliably finds VST3 plugins in Common Files\VST3, so ask for admin rights.
        const r = await copyBundleElevated(src, target.dir);
        if (r.ok) return { ok: true, path: r.dest, system: true, folder: target.dir };
        if (!r.declined) return { ok: false, error: "Couldn't replace the Bridge in Common Files\\VST3. If FL Studio or another DAW is open, close it and install again." };
        errors.push('Windows asked for admin rights and the copy did not happen.');
        continue;
      }
      const busy = err.code === 'EBUSY' || (err.code === 'EPERM' && String(err.path || '').includes(BRIDGE_BUNDLE));
      if (busy) return { ok: false, error: 'FL Studio has the Bridge open. Close FL Studio, then install again.' };
      errors.push(`${target.dir}: ${err.code || err.message}`);
    }
  }
  return { ok: false, error: `Couldn't copy the Bridge plugin. ${errors.join(' ')}`.trim() };
}

function bridgeInstalled() {
  for (const t of vst3Targets()) {
    const dest = path.join(t.dir, BRIDGE_BUNDLE);
    if (fs.existsSync(dest)) return { installed: true, path: dest, system: t.system, folder: t.dir };
  }
  return { installed: false };
}

let testing = null;
async function testPlugins(sender, { force = false } = {}) {
  if (testing) return testing;
  testing = (async () => {
    const loader = findNative(LOADER);
    if (!loader) return { ok: false, error: 'This copy of the app does not include the plugin tester. Use the build from the pull request.' };
    const scan = readJson(userFile('plugins.json'), null);
    if (!scan) return { ok: false, error: 'Scan your plugins first.' };
    const cache = readJson(userFile('plugin-tests.json'), {});
    const outcomes = await testAll(scan.plugins, {
      loader,
      cache,
      force,
      stat: (p) => fs.promises.stat(p),
      onProgress: (p) => sender.send('plugins:testProgress', p),
    });
    fs.writeFileSync(userFile('plugin-tests.json'), JSON.stringify({ ...cache, ...outcomes }));
    const result = applyTests(scan, outcomes);
    fs.writeFileSync(userFile('plugins.json'), JSON.stringify(result));
    return { ok: true, scan: result };
  })();
  try {
    return await testing;
  } finally {
    testing = null;
  }
}

// After a fresh scan, keep the results of earlier tests for plugins that haven't changed.
function reuseTests(scan) {
  const cache = readJson(userFile('plugin-tests.json'), {});
  const outcomes = {};
  for (const p of scan.plugins) {
    if (!testable(p)) continue;
    let st = null;
    try {
      st = fs.statSync(p.path);
    } catch {
      continue;
    }
    const hit = cache[cacheKey(p, st)];
    if (hit) outcomes[p.id] = hit;
  }
  return Object.keys(outcomes).length ? applyTests(scan, outcomes) : scan;
}

// ---- Autio, our own AI (the Engineer tab) -----------------------------------
// Runs right here on the artist's computer: no key, no internet, nothing to pay per use.
let autio = null;
// Build 0.3 could store a paid AI key. It isn't used any more, so don't leave it lying around.
const forgetOldKey = () => fs.rmSync(userFile('ai-key.bin'), { force: true });

function askAi(request) {
  try {
    autio ||= new Autio(fs.readFileSync(new URL('./src/core/autio/autio.bin', import.meta.url)));
    return { ok: true, answer: autio.ask(request) };
  } catch (err) {
    return { ok: false, error: `Autio had a problem: ${err.message}` };
  }
}

// ---- Talking to Autio -------------------------------------------------------
// The sound stays in this app's memory: it is never saved and never sent anywhere.
const voice = new VoiceHub({
  model: path.join(here, 'models', 'moonshine-tiny'),
  bridges: bridgeLink,
  onEvent: (e) => overlay?.webContents.send('voice:event', e),
});

const ears = new Ears(bridgeLink); // checks a few seconds of what a Bridge hears

function wireIpc() {
  forgetOldKey();
  ipcMain.handle('ai:ask', (_e, request) => askAi(request));
  ipcMain.handle('ears:listen', (_e, order) => ears.listen(order));
  ipcMain.handle('voice:start', (_e, opts) => voice.start(opts));
  ipcMain.handle('voice:stop', () => voice.stop());
  ipcMain.handle('voice:lesson', (_e, order) => voice.lesson(order));
  ipcMain.on('voice:taught', (_e, taught) => voice.setTaught(taught));
  ipcMain.on('voice:sound', (_e, audio) => voice.micSound(audio));
  ipcMain.on('voice:state', (_e, state) => voice.setState(state));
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
    const withTests = reuseTests(result);
    fs.writeFileSync(path.join(app.getPath('userData'), 'plugins.json'), JSON.stringify(withTests));
    return withTests;
  });
  ipcMain.handle('plugins:test', (e, opts) => testPlugins(e.sender, opts || {}));
  ipcMain.handle('bridge:list', () => ({ bridges: bridgeLink.list(), error: bridgeLink.error, ...bridgeInstalled(), bundled: Boolean(findNative(BRIDGE_BUNDLE)) }));
  ipcMain.handle('bridge:request', (_e, { id, order }) => bridgeLink.request(id, order));
  ipcMain.handle('bridge:install', () => installBridge());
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
  // The microphone too, but only its sound, and only for our own pages.
  const micOnly = (perm, d) => perm === 'media' && !(d?.mediaTypes || [d?.mediaType]).includes('video');
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb, d) => cb(allow.has(perm) || micOnly(perm, d)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm, _origin, d) => allow.has(perm) || micOnly(perm, d));
  wireIpc();
  await bridgeLink.start();
  bridgeLink.on((list) => {
    overlay?.webContents.send('bridge:list', list);
    voice.askBridges();
  });
  bridgeLink.onSound = (s) => {
    voice.bridgeSound(s);
    ears.sound(s);
  };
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
      ok &&= askAi({ text: 'turn my vocal down a bit' }).ok; // the AI's model loads here too
      const ears = await voice.start(); // and the speech model
      if (!ears.ok) console.log(ears.error);
      ok &&= ears.ok;
      console.log(`SMOKE ${ok ? 'OK' : 'FAIL'}`);
      app.exit(ok ? 0 : 1);
    });
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  bridgeLink.stop();
});
app.on('window-all-closed', () => app.quit());
