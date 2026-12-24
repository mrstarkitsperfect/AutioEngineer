// Stand-in for the Electron preload bridge, so the overlay can be opened in a
// plain browser for design work and automated screenshots. Not used in the app.
import { STARTER_PRESETS } from '../src/core/presets.mjs';
import { Autio } from '../src/core/autio/autio.mjs';

let devAutio = null;

const KEY = 'ae-dev-settings';
const listeners = {};
const on = (name) => (cb) => {
  (listeners[name] ||= []).push(cb);
  return () => {};
};
const fire = (name, data) => (listeners[name] || []).forEach((cb) => cb(data));

const devBridges = [];

export function installDevBridge() {
  let settings = {};
  try {
    settings = JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    settings = {};
  }
  const defaults = {
    setupDone: false, dawIds: [], activeDaw: null, simulator: true,
    midiPorts: { toFl: 'AutioEngineer to FL', fromFl: 'AutioEngineer from FL' },
    options: { beatsPerBar: 4, preRollBars: 1, punchMethod: 'dropin', autoContinueSec: 0, defaultLineBars: 2 },
    booth: { secondsPerLine: 4, fontScale: 1 }, disabledPlugins: [], windowPos: {}, session: {}, lyricsText: '', voice: { on: false, deviceId: '', taught: null },
    presets: STARTER_PRESETS, activePreset: null,
  };
  settings = { ...defaults, ...settings };
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* private mode */
    }
  };
  const fakeScan = {
    scannedAt: new Date().toISOString(),
    flDatabaseFound: true,
    libraries: [{ name: 'Native Instruments', path: 'Documents/Native Instruments' }],
    plugins: [
      { id: 'vst3:fabfilterproq3', name: 'FabFilter Pro-Q 3', format: 'vst3', category: 'EQ', status: 'works-basic', reason: 'FL Studio has this in its plugin list. Loads in your DAW. Full parameter control comes with the Bridge plugin (next build).' },
      { id: 'vst3:cla76', name: 'CLA-76', format: 'vst3', category: 'Compressor (1176 style)', status: 'works-basic', reason: 'Loads in your DAW. Full parameter control comes with the Bridge plugin (next build).' },
      { id: 'fl:fruitylimiter', name: 'Fruity Limiter', format: 'fl', category: 'Limiter', status: 'works-basic', stock: true, reason: 'FL Studio stock plugin. AutioEngineer can pick presets; full control comes with the Bridge plugin.' },
      { id: 'vst2:oldverb', name: 'OldVerb', format: 'vst2', category: 'Reverb', status: 'works-basic', reason: '32-bit plugin. FL runs it through its bridge, which can be less stable. A 64-bit version is better.' },
      { id: 'aax:protoolsonly', name: 'Pro Tools Only EQ', format: 'aax', category: 'EQ', status: 'not-supported', reason: 'AAX plugins only load in Pro Tools. FL Studio cannot use this format.' },
    ],
  };
  for (let i = 1; i <= 30; i++) {
    fakeScan.plugins.push({ id: `vst3:extra${i}`, name: `Extra Plugin ${String(i).padStart(2, '0')}`, format: 'vst3', category: 'EQ', status: 'works-full', path: `C:/Program Files/Common Files/VST3/Extra Plugin ${i}.vst3`, reason: 'Loaded and ran audio in a sandbox test.' });
  }
  fakeScan.counts = { 'works-full': 0, 'works-basic': 4, 'not-supported': 1, crashed: 0 };
  window.ae = {
    dev: true,
    getSettings: async () => structuredClone(settings),
    setSettings: async (patch) => {
      settings = { ...settings, ...patch };
      save();
      return structuredClone(settings);
    },
    detectDaws: async () => [{ id: 'fl', paths: ['C:/Program Files/Image-Line/FL Studio 2026'], versions: ['2026'] }],
    appInfo: async () => ({ platform: 'win32', version: '0.1.0', hotkeys: { keys: { 'CommandOrControl+Alt+A': 'toggle', 'CommandOrControl+Alt+G': 'go', 'CommandOrControl+Alt+R': 'redo', 'CommandOrControl+Alt+S': 'stop' }, failed: [] } }),
    scanPlugins: async () => {
      for (let i = 1; i <= 4; i++) {
        fire('plugins:progress', { step: i, steps: 4, label: 'Scanning…' });
        await new Promise((r) => setTimeout(r, 120));
      }
      return structuredClone(fakeScan);
    },
    lastScan: async () => null,
    testPlugins: async () => {
      for (let i = 1; i <= 3; i++) {
        fire('plugins:testProgress', { step: i, steps: 3, label: 'Testing…' });
        await new Promise((r) => setTimeout(r, 120));
      }
      const scan = structuredClone(fakeScan);
      scan.plugins[0] = { ...scan.plugins[0], status: 'works-full', path: 'C:/Program Files/Common Files/VST3/FabFilter Pro-Q 3.vst3', reason: 'Loaded and ran audio in a sandbox test. The Bridge can host it and set its 412 controls.' };
      scan.plugins[1] = { ...scan.plugins[1], status: 'crashed', reason: 'Crashed while getting ready to play in the sandbox test, so the Bridge won\'t load it. It may still work inside FL Studio.' };
      scan.counts = { 'works-full': 1, 'works-basic': 2, 'not-supported': 1, crashed: 1 };
      fakeScan.plugins = scan.plugins;
      fakeScan.counts = scan.counts;
      return { ok: true, scan };
    },
    bridgeInfo: async () => ({ bridges: devBridges, installed: true, system: true, folder: 'C:/Program Files/Common Files/VST3', bundled: true }),
    bridgeRequest: async (id, order) => {
      const b = devBridges.find((x) => x.id === id);
      if (order.t === 'add') b.chain.push({ slot: `s${b.chain.length + 1}`, name: order.path.split('/').pop().replace('.vst3', ''), vendor: 'FabFilter', params: 412, latency: 0, hasEditor: true, bypass: false });
      if (order.t === 'move') {
        const from = b.chain.findIndex((s) => s.slot === order.slot);
        const [slot] = b.chain.splice(from, 1);
        b.chain.splice(order.to, 0, slot);
      }
      if (order.t === 'remove') b.chain = b.chain.filter((s) => s.slot !== order.slot);
      if (order.t === 'bypass') b.chain.find((s) => s.slot === order.slot).bypass = order.on;
      fire('bridge:list', structuredClone(devBridges));
      return { ok: true };
    },
    installBridge: async () => ({ ok: true, folder: 'C:/Program Files/Common Files/VST3', system: true }),
    // No speech model in the browser: tests send what was heard with __fireDev('voice:event', ...).
    voiceStart: async () => ({ ok: true }), voiceStop: async () => {}, voiceLesson: async (o) => (o.on ? null : { kind: o.kind, rows: [[1], [1], [1]] }),
    voiceTaught: () => {}, voiceSound: () => {}, voiceState: () => {}, onVoice: on('voice:event'),
    onTestProgress: on('plugins:testProgress'), onBridges: on('bridge:list'),
    askAi: async (request) => {
      devAutio ||= new Autio(new Uint8Array(await (await fetch('../src/core/autio/autio.bin')).arrayBuffer()));
      return { ok: true, answer: devAutio.ask(request) };
    },
    installFlScript: async () => ({ ok: true, paths: ['C:/Users/Artist/OneDrive/Documents/Image-Line/FL Studio/Settings/Hardware/AutioEngineer'] }),
    pickFlUserData: async () => ({ ok: false, canceled: true }),
    openFlScriptFolder: async () => {},
    setMode: (mode) => {
      document.documentElement.dataset.devMode = mode;
      fire('win:mode', mode);
    },
    moveBy: () => {}, moved: () => {},
    openBooth: () => window.open('booth.html', 'booth'),
    closeBooth: () => {}, boothState: (s) => { window.__boothState = s; }, boothReady: () => {}, boothAction: () => {},
    quit: () => {},
    onMode: on('win:mode'), onHotkey: on('hotkey'), onScanProgress: on('plugins:progress'),
    onBoothState: on('booth:state'), onBoothReady: on('booth:ready'), onBoothClosed: on('booth:closed'),
  };
  window.__fireDev = fire;
  window.__devBridges = devBridges;
}
