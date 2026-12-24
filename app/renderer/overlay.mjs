// AutioEngineer overlay: first-run setup, collapsed button, mini bar, side panel.
import { DAWS } from '../src/core/daws.mjs';
import { Session, STYLES } from '../src/core/session.mjs';
import { parseLyrics, serializeLyrics, tagSummary, nextLineIndex } from '../src/core/lyrics.mjs';
import { FLStudioAdapter, SCRIPT_VERSION } from '../src/adapters/flstudio.mjs';
import { SimulatorAdapter } from '../src/adapters/simulator.mjs';
import { BRIDGE_VERSION, FL_SUPPORTED } from '../src/core/versions.mjs';
import { Engineer } from '../src/core/engineer.mjs';
import { Voice } from './voice.mjs';
import { capturePreset, upsertPreset, removePreset, findPreset, presetChanged, cleanName } from '../src/core/presets.mjs';

if (!window.ae) {
  const { installDevBridge } = await import('./dev-bridge.mjs');
  installDevBridge();
}
const ae = window.ae;

// ---------------------------------------------------------------------------
// tiny DOM helper
// ---------------------------------------------------------------------------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const ICONS = {
  collapse: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="8" r="5"/></svg>',
  mini: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="2" y="6" width="12" height="4" rx="2"/></svg>',
  expand: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="2" width="10" height="12" rx="2"/></svg>',
  gear: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/></svg>',
  mic: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="6" y="2" width="4" height="8" rx="2"/><path d="M3.5 8a4.5 4.5 0 0 0 9 0M8 12.5V14"/></svg>',
  chat: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2 3.5h12v8H7.5L4.5 14v-2.5H2z"/></svg>',
  booth: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1.5" y="3" width="13" height="8.5" rx="1.5"/><path d="M5.5 14h5"/></svg>',
};
const icon = (name) => h('span', { html: ICONS[name] });

// A dropdown drawn inside the page. Native <select> popups open as separate OS windows,
// and the overlay re-lifts itself above everything when it loses focus, which hid them.
function choice(id, value, options, onChange, { disabled = false, style = '', cls = '', placeholder = 'Pick…' } = {}) {
  const current = options.find((o) => o.value === value);
  const open = ui.openChoice === id && !disabled;
  return h('div', { class: `choice ${cls}`, style, 'data-choice': id },
    h('button', { type: 'button', class: 'choice-btn', disabled, onClick: () => { ui.openChoice = open ? null : id; render(true); } },
      h('span', { class: 'choice-label' }, current ? current.label : placeholder), h('span', { class: 'choice-caret' }, '▾')),
    open ? h('div', { class: 'choice-list', 'data-scroll': `choice:${id}` }, options.map((o) => h('button', {
      type: 'button',
      class: `choice-item ${o.value === value ? 'on' : ''}`,
      onClick: () => { ui.openChoice = null; onChange(o.value); render(true); },
    }, o.label))) : null);
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ui.openChoice) {
    ui.openChoice = null;
    render(true);
  }
});
document.addEventListener('mousedown', (e) => {
  if (ui.openChoice && !e.target.closest?.(`[data-choice="${ui.openChoice}"]`)) {
    ui.openChoice = null;
    render(true);
  }
});

// ---------------------------------------------------------------------------
// app state
// ---------------------------------------------------------------------------
const ui = {
  mode: 'setup',
  tab: 'session',
  setupStep: 'welcome',
  detected: [],
  scan: null,
  scanProgress: null,
  scanning: false,
  pluginFilter: 'all',
  pluginQuery: '',
  presetNaming: null, // text while naming a new preset
  lyricsEdit: false,
  stamping: false,
  stampIndex: 0,
  installMsg: '',
  ports: { toFl: false, fromFl: false },
  boothOpen: false,
  testing: false,
  testProgress: null,
  testMsg: '',
  bridges: [], // Bridge plugins connected right now (one per DAW insert)
  bridgeInfo: null, // installed? bundled?
  bridgeSel: null,
  bridgeMsg: '',
  installBridgeMsg: '',
  bridgeBusy: false,
  addPick: '',
  openChoice: null, // id of the dropdown that is open
  chatDraft: '',
  chatFocus: false, // put the cursor back in the Engineer box after a redraw
  confirmDelete: null, // preset name waiting for a second click on Delete
};
let settings;
let appInfo;
let session;
let adapter;
let engineer;
let voice;
let snap;

const root = document.getElementById('root');

async function init() {
  settings = await ae.getSettings();
  appInfo = await ae.appInfo();
  ui.scan = await ae.lastScan();
  ui.detected = await ae.detectDaws();
  ae.onMode((mode) => {
    ui.mode = mode;
    render(true);
  });
  ae.onHotkey(handleHotkey);
  ae.onScanProgress((p) => {
    ui.scanProgress = p;
    render(true);
  });
  ae.onTestProgress?.((p) => {
    ui.testProgress = p;
    render(true);
  });
  ae.onBridges?.((list) => {
    ui.bridges = list;
    render(true);
  });
  refreshBridges();
  ae.onBoothReady(() => sendBooth());
  ae.onBoothClosed(() => {
    ui.boothOpen = false;
    render(true);
  });
  voice = new Voice({
    ae,
    getState: () => ({
      playing: snap?.daw.playing,
      recording: snap?.daw.recording || snap?.phase === 'recording' || snap?.phase === 'rolling',
      tempo: snap?.daw.tempo,
      waiting: engineer?.messages.at(-1)?.planState === 'waiting',
    }),
    tell: (text) => sendChat(text),
    understood: async (text) => {
      const a = await askAi({ text, context: await engineer.context() });
      return a.sure >= 0.85 && !['UNK', 'GREET', 'THANKS', 'REC', null].includes(a.about);
    },
    onChange: () => render(true),
  });
  if (settings.setupDone) {
    await startSession();
    if (settings.voice.on) toggleVoice(true);
    ui.mode = 'collapsed';
  } else {
    // Pre-select installed DAWs so most people just confirm.
    if (!settings.dawIds.length) settings.dawIds = ui.detected.map((d) => d.id);
    ui.mode = 'setup';
  }
  ae.setMode(ui.mode);
  render(true);
  window.__aeReady = true;
}

async function save(patch) {
  settings = await ae.setSettings(patch);
  return settings;
}

// ---------------------------------------------------------------------------
// DAW connection + session
// ---------------------------------------------------------------------------
async function makeAdapter() {
  if (settings.simulator) return new SimulatorAdapter();
  if (settings.activeDaw !== 'fl') return null; // Basic mode for other DAWs is next
  let midiAccess = null;
  try {
    midiAccess = await navigator.requestMIDIAccess({ sysex: true });
  } catch (err) {
    console.warn('MIDI access refused', err);
  }
  return new FLStudioAdapter({ midiAccess, ports: settings.midiPorts });
}

window.addEventListener('pagehide', () => adapter?.leave?.());

let penNews = () => {}; // the lyric writer's percent or next line
ae.onPen?.((news) => penNews(news));

async function startSession() {
  if (adapter) adapter.stopAdapter?.();
  adapter = await makeAdapter();
  const saved = settings.session || {};
  session = new Session({ adapter, options: settings.options, saved: { ...saved, lines: parseLyrics(settings.lyricsText) } });
  engineer = adapter ? new Engineer({
    session,
    adapter,
    askAi,
    ears: { bridges: () => ui.bridges, request: (id, order) => ae.bridgeRequest(id, order), listen: (order) => ae.earsListen(order) },
    eyes: { look: () => ae.screenLook(), point: (box) => ae.screenPoint(box) },
    pen: {
      ready: () => ae.penReady(),
      get: (told) => { penNews = told; return ae.penGet(); },
      write: (order, told) => { penNews = told; return ae.penWrite(order); },
      rhymes: (word) => ae.penRhymes(word),
      stop: () => ae.penStop(),
    },
    fixer: { diagnose: (name) => ae.diagnosePlugin(name), broken: () => ae.brokenPlugins(), fix: (id) => ae.fixPlugin(id), unfix: (id) => ae.unfixPlugin(id) },
    lyrics: { get: () => settings.lyricsText, set: setLyricsText },
    setPreRoll: (bars) => setOption('preRollBars', bars),
    onChange: () => render(true),
  }) : null;
  if (adapter) {
    adapter.on('ports', (p) => {
      ui.ports = p;
    });
    adapter.start();
    ui.ports = adapter.portStatus();
  }
  let lastSaved = '';
  session.on((s) => {
    snap = s;
    render();
    sendBooth();
    const keep = JSON.stringify({ style: s.style, takes: s.takes, selectedLine: s.selectedLine, takeStartBar: s.takeStartBar, punch: s.punch });
    if (keep !== lastSaved) {
      lastSaved = keep;
      save({ session: JSON.parse(keep) });
    }
  });
  snap = session.snapshot();
}

async function askAi(request) {
  const r = await ae.askAi(request);
  if (!r.ok) throw new Error(r.error);
  return r.answer;
}

async function toggleVoice(on) {
  await save({ voice: { ...settings.voice, on } });
  if (on && engineer) await voice.start(settings.voice);
  else await voice.stop();
  render(true);
}

function setLyricsText(text) {
  save({ lyricsText: text });
  settings.lyricsText = text;
  session.setLines(parseLyrics(text));
}

function handleHotkey(action) {
  if (action === 'toggle') {
    setMode(ui.mode === 'panel' ? 'collapsed' : 'panel');
    return;
  }
  if (!session) return;
  if (action === 'go') {
    if (snap.phase === 'recording' || snap.phase === 'rolling') session.stop();
    else session.go();
  }
  if (action === 'redo') session.redo();
  if (action === 'stop') session.stop();
}

function setMode(mode) {
  ui.mode = mode;
  ae.setMode(mode);
  render(true);
}

let boothTimer = null;
function sendBooth() {
  if (!snap || boothTimer) return;
  boothTimer = setTimeout(() => {
    boothTimer = null;
    ae.boothState({ ...snap, booth: settings.booth });
  }, 50);
}

// ---------------------------------------------------------------------------
// rendering: rebuild on structural changes, patch live numbers otherwise
// ---------------------------------------------------------------------------
let lastKey = '';
let rebuilding = false;
let chatSeen = null;
function structureKey() {
  if (!snap) return `${ui.mode}`;
  const { daw, ...rest } = snap;
  const dawKey = { ...daw, pos: undefined, bar: undefined };
  const { scan, presetNaming, chatDraft, ...uiRest } = ui;
  uiRest.naming = presetNaming !== null;
  // The message counters tick every second; they are patched in place (patchLive), so only
  // whether each side has been heard at all changes the layout. Rebuilding every second
  // swallowed clicks and reset open lists.
  const st = adapter?.stats;
  const link = st ? [{ ...st, sent: !!st.sent, received: !!st.received, flHeard: !!st.flHeard, lastAt: undefined, lastType: undefined }, adapter.listPorts?.()] : null;
  return JSON.stringify([voice && [voice.on, voice.status, voice.from, voice.error, voice.micError, voice.lesson], engineer?.snapshot(), link, uiRest, scan?.scannedAt, settings?.disabledPlugins, settings?.presets, settings?.activePreset, rest.phase, rest.style, rest.takes, rest.lines, rest.selectedLine, rest.takeStartBar, rest.punch, rest.message, rest.autoAt, rest.doubleNext, rest.options, dawKey, rest.reviewTakeId]);
}

function render(force = false) {
  const key = structureKey();
  if (!force && key === lastKey) {
    patchLive();
    return;
  }
  // Don't rebuild under the artist's cursor while they type.
  const active = document.activeElement;
  if (!force && active && (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && active.type !== 'checkbox'))) {
    patchLive();
    return;
  }
  lastKey = key;
  // A rebuild makes fresh elements, so carry over where each list was scrolled to.
  const scrolls = new Map([...root.querySelectorAll('[data-scroll]')].map((el) => [el.dataset.scroll, el.scrollTop]));
  rebuilding = true; // removing the focused box also blurs it; that isn't the artist leaving
  root.replaceChildren(view());
  rebuilding = false;
  for (const el of root.querySelectorAll('.choice-list')) placeChoiceList(el);
  for (const el of root.querySelectorAll('[data-scroll]')) {
    if (scrolls.has(el.dataset.scroll)) el.scrollTop = scrolls.get(el.dataset.scroll);
    else if (el.classList.contains('choice-list')) el.querySelector('.choice-item.on')?.scrollIntoView({ block: 'nearest' });
  }
  // A new message scrolls the chat to the end; other redraws leave it where it was.
  const chat = root.querySelector('.chat');
  const newest = engineer?.messages.at(-1)?.id;
  if (chat && (newest !== chatSeen || engineer.busy)) {
    chat.scrollTop = chat.scrollHeight;
    chatSeen = newest;
  }
  const box = root.querySelector('.chat-input');
  if (box && ui.chatFocus) {
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }
  patchLive();
}

// Keep an open dropdown inside the window: line it up with the right edge when it would
// run off the side, and open it upwards when there is more room above than below.
function placeChoiceList(el) {
  const box = el.closest('.body') || root;
  const area = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (r.right > area.right - 4) { el.style.left = 'auto'; el.style.right = '0'; }
  const btn = el.parentElement.getBoundingClientRect();
  const below = area.bottom - btn.bottom;
  const above = btn.top - area.top;
  if (r.height > below - 8 && above > below) {
    el.style.top = 'auto';
    el.style.bottom = 'calc(100% + 4px)';
    el.style.maxHeight = `${Math.min(240, above - 12)}px`;
  } else if (r.height > below - 8) {
    el.style.maxHeight = `${Math.max(80, below - 12)}px`;
  }
}

function patchLive() {
  if (adapter?.stats) for (const el of root.querySelectorAll('[data-live="link"]')) el.textContent = linkText(adapter.stats);
  if (!snap) return;
  for (const el of root.querySelectorAll('[data-live="bar"]')) el.textContent = `Bar ${snap.daw.bar ?? 1}`;
  for (const el of root.querySelectorAll('[data-live="auto"]')) {
    el.textContent = snap.autoAt ? `Next take in ${Math.max(0, Math.ceil((snap.autoAt - Date.now()) / 1000))}s` : '';
  }
}
setInterval(() => snap?.autoAt && patchLive(), 250);
// Keep the connection check live while FL isn't connected yet.
setInterval(() => adapter?.stats && !snap?.daw.connected && render(), 1000);

function view() {
  if (ui.mode === 'setup') return setupView();
  if (ui.mode === 'collapsed') return orbView();
  if (ui.mode === 'mini') return miniView();
  return panelView();
}

// Drag the window by any element with this handler; a short press is a click.
function draggable(onClick) {
  return (e) => {
    if (e.button !== 0) return;
    let lastX = e.screenX;
    let lastY = e.screenY;
    let moved = 0;
    const move = (ev) => {
      const dx = ev.screenX - lastX;
      const dy = ev.screenY - lastY;
      lastX = ev.screenX;
      lastY = ev.screenY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 4) ae.moveBy(dx, dy);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      if (moved > 4) ae.moved();
      else if (onClick) onClick();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
}

// ---------------------------------------------------------------------------
// collapsed + mini
// ---------------------------------------------------------------------------
function orbView() {
  const phase = snap?.phase || 'offline';
  const label = phase === 'recording' ? 'REC' : 'AE';
  return h('div', {
    class: 'orb', 'data-phase': phase, title: snap?.status.title || 'AutioEngineer',
    onMousedown: draggable(() => setMode('panel')),
    onContextmenu: (e) => {
      e.preventDefault();
      setMode('mini');
    },
  }, label);
}

function miniView() {
  const s = snap;
  const takes = s ? s.takes.length : 0;
  return h('div', { class: 'shell mini' },
    h('div', { class: 'orb', 'data-phase': s?.phase || 'offline', style: 'position:static;width:40px;height:40px;font-size:12px;flex:none', onMousedown: draggable(() => setMode('collapsed')) }, s?.phase === 'recording' ? 'REC' : 'AE'),
    h('div', { class: 'status drag', onMousedown: draggable() },
      h('b', {}, s?.status.title || 'AutioEngineer'),
      h('span', {}, `${STYLES[s?.style || 'one-take'].name} · ${takes} take${takes === 1 ? '' : 's'} · `, h('span', { 'data-live': 'bar' }))),
    h('button', { class: 'icon-btn', title: 'Tell the engineer what you want', onClick: openEngineer }, icon('chat')),
    goButton('go-mini'),
    h('button', { class: 'icon-btn', title: 'Open panel', onClick: () => setMode('panel') }, icon('expand')));
}

function goButton(extra = '') {
  const s = snap;
  if (!s) return h('span');
  if (s.phase === 'recording' || s.phase === 'rolling') return h('button', { class: `btn danger ${extra}`, onClick: () => session.stop() }, 'Stop');
  if (s.phase === 'review') return h('button', { class: `btn primary ${extra}`, onClick: () => session.go(), title: 'Keep that take and go again' }, 'Go');
  return h('button', { class: `btn primary ${extra}`, disabled: s.phase !== 'ready', onClick: () => session.go() }, 'Go');
}

// ---------------------------------------------------------------------------
// panel
// ---------------------------------------------------------------------------
const TABS = [
  ['session', 'Session'], ['engineer', 'Engineer'], ['takes', 'Takes'], ['lyrics', 'Lyrics'], ['plugins', 'Plugins'], ['mix', 'Mix'], ['master', 'Master'],
];

function panelView() {
  const tab = ui.tab;
  return h('div', { class: 'shell' },
    h('div', { class: 'head drag', onMousedown: draggable() },
      h('div', { class: 'brand' }, 'Autio', h('em', {}, 'Engineer')),
      connectionPill(),
      h('div', { class: 'spacer' }),
      h('button', { class: 'icon-btn', title: 'Settings', onMousedown: (e) => e.stopPropagation(), onClick: () => { ui.tab = 'settings'; render(true); } }, icon('gear')),
      h('button', { class: 'icon-btn', title: 'Mini bar', onMousedown: (e) => e.stopPropagation(), onClick: () => setMode('mini') }, icon('mini')),
      h('button', { class: 'icon-btn', title: 'Collapse (Ctrl+Alt+A)', onMousedown: (e) => e.stopPropagation(), onClick: () => setMode('collapsed') }, icon('collapse'))),
    h('div', { class: 'tabs' }, TABS.map(([id, name]) => h('button', { class: tab === id ? 'on' : '', onClick: () => { ui.tab = id; render(true); } }, name))),
    h('div', { class: 'body', 'data-scroll': `tab:${tab}` }, tabView(tab)));
}

function connectionPill() {
  if (!snap) return h('span', { class: 'pill' }, 'Starting…');
  if (settings.simulator) return h('span', { class: 'pill warn' }, h('span', { class: 'dot' }), 'Simulator');
  if (!adapter) return h('span', { class: 'pill' }, 'Basic mode soon');
  if (!snap.daw.connected) return h('span', { class: 'pill' }, h('span', { class: 'dot' }), 'Not connected');
  const sup = snap.daw.support;
  return h('span', { class: `pill ${sup?.status === 'supported' ? 'ok' : 'warn'}`, title: sup?.note || '' }, h('span', { class: 'dot' }), sup?.label || 'FL Studio');
}

function tabView(tab) {
  if (!session) return h('div', { class: 'muted' }, 'Starting…');
  switch (tab) {
    case 'session': return sessionTab();
    case 'engineer': return engineerTab();
    case 'takes': return takesTab();
    case 'lyrics': return lyricsTab();
    case 'plugins': return pluginsTab();
    case 'mix': return mixTab();
    case 'master': return laterTab('Master', 'Streaming-ready loudness for Spotify, Apple Music, YouTube or club, with true-peak safety and reference matching.');
    case 'settings': return settingsTab();
    default: return h('div');
  }
}

// ---- Mix tab: the vocal chain inside the Bridge plugin ------------------------
async function refreshBridges() {
  if (!ae.bridgeInfo) return;
  const info = await ae.bridgeInfo();
  ui.bridgeInfo = info;
  ui.bridges = info.bridges || [];
  render(true);
}

async function bridgeOrder(order, okMsg = '') {
  const b = currentBridge();
  if (!b) return null;
  ui.bridgeBusy = true;
  ui.bridgeMsg = '';
  render(true);
  try {
    const r = await ae.bridgeRequest(b.id, order);
    ui.bridgeMsg = r?.ok ? okMsg : r?.error || 'The Bridge did not answer.';
    return r;
  } finally {
    ui.bridgeBusy = false;
    render(true);
  }
}

function currentBridge() {
  const list = ui.bridges || [];
  return list.find((b) => b.id === ui.bridgeSel) || list.find((b) => /vox|vocal|voc\b|lead|mic/i.test(b.track || '')) || list[0] || null;
}

function chainCandidates() {
  const off = new Set(settings.disabledPlugins);
  return (ui.scan?.plugins || []).filter((p) => p.status === 'works-full' && p.path && !off.has(p.id) && !p.test?.isInstrument);
}

function mixTab() {
  const out = [];
  const b = currentBridge();
  const info = ui.bridgeInfo;
  if (!b) {
    const installed = info?.installed;
    out.push(h('div', { class: 'card' },
      h('h3', {}, 'Vocal chain'),
      h('p', { class: 'small', style: 'margin:0 0 8px' }, 'Your own plugins, run by AutioEngineer, on the vocal track. The AutioEngineer Bridge plugin sits on that mixer insert in FL and hosts the chain, so you hear it while you record.'),
      h('ol', { class: 'steps small' },
        h('li', {}, installed ? h('span', {}, 'Bridge installed in ', h('code', { style: 'user-select:text' }, info.folder), '. ') : 'Install the Bridge plugin. ',
          h('button', { class: 'btn sm', style: 'margin-left:4px', disabled: ui.bridgeBusy, onClick: runInstallBridge }, installed ? 'Reinstall' : 'Install the Bridge')),
        installed && !info.system ? h('li', {}, 'This folder is only for other DAWs: FL Studio does not load VST3 plugins from it. Click Reinstall and allow the admin prompt so it goes into Common Files\\VST3.') : null,
        h('li', {}, 'In FL: Options > Manage plugins > Find plugins. "AutioEngineer Bridge" shows up under Effects.'),
        h('li', {}, 'Put "AutioEngineer Bridge" in a slot on your vocal insert in the mixer.'),
        h('li', {}, 'It connects by itself. Name the insert "Vocal" or "Lead Vox" so AutioEngineer picks it.')),
      ui.installBridgeMsg ? h('div', { class: 'small', style: 'margin-top:8px;color:var(--warn);user-select:text' }, ui.installBridgeMsg) : null,
      info?.error ? h('div', { class: 'small', style: 'margin-top:8px;color:var(--warn)' }, info.error) : null));
    return out;
  }

  const chain = b.chain || [];
  const outdated = ui.bridges.some((x) => x.version !== BRIDGE_VERSION);
  const latency = chain.filter((s) => !s.bypass).reduce((n, s) => n + (s.latency || 0), 0);
  out.push(h('div', { class: 'card' },
    h('div', { class: 'row' },
      h('h3', { style: 'margin:0' }, 'Vocal chain'),
      h('div', { class: 'spacer' }),
      ui.bridges.length > 1
        ? choice('bridge', b.id, ui.bridges.map((x) => ({ value: x.id, label: x.track || 'Unnamed insert' })), (v) => { ui.bridgeSel = v; }, { cls: 'small' })
        : h('span', { class: 'pill st-works-full' }, b.track || 'Bridge connected')),
    h('div', { class: 'small muted', style: 'margin-top:4px' }, `${chain.length} plugin${chain.length === 1 ? '' : 's'}${latency ? ` · ${latency} samples latency` : ''}${b.sampleRate ? ` · ${Math.round(b.sampleRate / 100) / 10} kHz` : ''}`),
    outdated ? h('div', { class: 'small', style: 'margin-top:8px' },
      h('span', { style: 'color:var(--warn)' }, `FL is running an older Bridge${b.version ? ` (${b.version})` : ''}, so Autio can't hear through it. Close FL Studio, reinstall it here, then open FL again. `),
      h('button', { class: 'btn sm', disabled: ui.bridgeBusy, onClick: runInstallBridge }, 'Reinstall'),
      ui.installBridgeMsg ? h('div', { style: 'margin-top:6px;color:var(--warn);user-select:text' }, ui.installBridgeMsg) : null) : null,
    chain.length ? h('div', { class: 'list', style: 'margin-top:8px' }, chain.map((slot, i) => h('div', { class: `item ${slot.bypass ? 'off' : ''}`, style: 'flex-wrap:wrap' },
      h('div', { class: 'main' },
        h('div', { class: 'name' }, `${i + 1}. ${slot.name}`),
        h('div', { class: 'sub' }, [slot.vendor, `${slot.params} controls`, slot.latency ? `${slot.latency} smp` : ''].filter(Boolean).join(' · '))),
      h('div', { class: 'row', style: 'gap:4px;margin-left:auto' },
        h('button', { class: 'btn sm ghost', title: 'Move up', disabled: ui.bridgeBusy || i === 0, onClick: () => bridgeOrder({ t: 'move', slot: slot.slot, to: i - 1 }) }, '↑'),
        h('button', { class: 'btn sm ghost', title: 'Move down', disabled: ui.bridgeBusy || i === chain.length - 1, onClick: () => bridgeOrder({ t: 'move', slot: slot.slot, to: i + 1 }) }, '↓'),
        h('button', { class: 'btn sm', disabled: ui.bridgeBusy, onClick: () => bridgeOrder({ t: 'bypass', slot: slot.slot, on: !slot.bypass }) }, slot.bypass ? 'Off' : 'On'),
        h('button', { class: 'btn sm', disabled: ui.bridgeBusy || !slot.hasEditor, onClick: () => bridgeOrder({ t: 'show', slot: slot.slot, on: true }) }, 'Open'),
        h('button', { class: 'btn sm ghost', title: 'Remove', disabled: ui.bridgeBusy, onClick: () => bridgeOrder({ t: 'remove', slot: slot.slot }) }, '✕')))))
      : h('div', { class: 'small faint', style: 'margin-top:8px' }, 'Empty. Add your first plugin below; it goes on the vocal insert in FL right away.')));

  const picks = chainCandidates();
  out.push(h('div', { class: 'card' },
    h('h3', {}, 'Add a plugin'),
    picks.length
      ? h('div', { class: 'row' },
        choice('addPick', ui.addPick, picks.map((p) => ({ value: p.path, label: `${p.name} · ${p.category.split(' (')[0]}` })), (v) => { ui.addPick = v; }, { style: 'flex:1;min-width:0', placeholder: 'Pick a plugin…' }),
        h('button', { class: 'btn sm primary', disabled: ui.bridgeBusy || !ui.addPick, onClick: async () => {
          const r = await bridgeOrder({ t: 'add', path: ui.addPick }, '');
          if (r?.ok) { ui.addPick = ''; render(true); }
        } }, ui.bridgeBusy ? 'Loading…' : 'Add'))
      : h('div', { class: 'small muted' }, 'Only plugins that passed the sandbox test can go in the chain. Open Plugins and click "Test plugins".'),
    ui.bridgeMsg ? h('div', { class: 'small', style: 'margin-top:8px;color:var(--warn);user-select:text' }, ui.bridgeMsg) : null,
    h('div', { class: 'small faint', style: 'margin-top:8px' }, 'The chain is saved in your FL project with the Bridge, so it comes back when you reopen the beat.')));

  out.push(h('div', { class: 'card small muted' }, h('h3', {}, 'Coming next'), 'Automatic cleanup, tuning, compression and space, set by ear and balanced to the beat.'));
  return out;
}

async function runInstallBridge() {
  ui.bridgeBusy = true;
  render(true);
  try {
    const r = await ae.installBridge();
    ui.installBridgeMsg = r.ok
      ? `Installed in ${r.folder}. Now run "Find plugins" in FL (Options > Manage plugins).`
      : r.error;
  } finally {
    ui.bridgeBusy = false;
    await refreshBridges();
  }
}

function laterTab(name, what) {
  return h('div', { class: 'card' }, h('h3', {}, name), h('p', { style: 'margin:0 0 8px' }, what), h('p', { class: 'muted small', style: 'margin:0' }, 'Coming in a later build, once recording is approved.'));
}

// ---- Session tab ----------------------------------------------------------
function sessionTab() {
  const s = snap;
  const busy = s.phase === 'recording' || s.phase === 'rolling';
  const out = [];
  out.push(h('div', { class: 'status-card', 'data-phase': s.phase },
    h('div', { class: 'title' }, s.status.title),
    h('div', { class: 'detail' }, s.status.detail),
    s.message ? h('div', { class: 'small', style: 'margin-top:8px;color:var(--warn)' }, s.message) : null));

  if (s.phase === 'offline' && !settings.simulator) {
    out.push(h('div', { class: 'card' },
      h('h3', {}, 'Connect FL Studio'),
      portChecks(),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn sm', onClick: () => { ui.tab = 'settings'; render(true); } }, 'Setup steps'),
        h('button', { class: 'btn sm ghost', onClick: () => adapter?.sayHello?.() }, 'Test connection'))));
  }

  // Recording Style
  out.push(h('div', { class: 'card' },
    h('h3', {}, 'Recording Style'),
    presetBar(busy),
    h('div', { class: 'seg' }, Object.entries(STYLES).map(([id, st]) => h('button', { class: s.style === id ? 'on' : '', disabled: busy, onClick: () => session.setStyle(id) }, st.name))),
    h('div', { class: 'small muted', style: 'margin-top:8px' }, STYLES[s.style].blurb),
    s.style === 'one-take' ? oneTakeControls() : punchControls()));

  // The big button
  if (s.phase === 'review') {
    out.push(h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onClick: () => session.keep() }, 'Keep'),
      h('button', { class: 'btn', onClick: () => session.redo() }, 'Redo'),
      h('button', { class: 'btn', onClick: () => session.double() }, 'Double')));
    out.push(h('button', { class: 'btn primary big', onClick: () => session.go() }, 'GO AGAIN'));
    out.push(h('div', { class: 'small muted', 'data-live': 'auto', style: 'text-align:center;min-height:16px' }));
  } else if (busy) {
    out.push(h('button', { class: 'btn danger big', onClick: () => session.stop() }, 'STOP'));
  } else {
    out.push(h('button', { class: 'btn primary big', disabled: s.phase !== 'ready', onClick: () => session.go() }, 'GO'));
  }

  out.push(h('div', { class: 'row small muted' },
    h('span', { 'data-live': 'bar' }),
    s.daw.tempo ? h('span', {}, `· ${s.daw.tempo} BPM`) : null,
    h('span', {}, `· ${s.takes.length} take${s.takes.length === 1 ? '' : 's'}`),
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn sm', onClick: () => { ae.openBooth(); ui.boothOpen = true; } }, icon('booth'), ' Booth view')));

  if (settings.simulator && adapter instanceof SimulatorAdapter) {
    out.push(h('div', { class: 'card' },
      h('h3', {}, 'Simulator'),
      h('div', { class: 'small muted', style: 'margin-bottom:8px' }, 'Pretend to be FL Studio. Turn this off in Settings to use the real thing.'),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn sm', onClick: () => adapter.toggleArm() }, s.daw.armed.length ? 'Disarm track' : 'Arm a track'),
        h('button', { class: 'btn sm', onClick: () => adapter.pressStop() }, 'Artist hits stop in FL'))));
  }

  out.push(h('div', { class: 'small faint' }, hotkeyLine()));
  return out;
}

function hotkeyLine() {
  const keys = Object.entries(appInfo?.hotkeys?.keys || {});
  const mac = appInfo?.platform === 'darwin';
  return keys.map(([k, a]) => `${k.replace('CommandOrControl', mac ? 'Cmd' : 'Ctrl')} ${a}`).join(' · ');
}

// Number box that keeps its value in range: whole numbers unless step is a fraction,
// and an empty or silly entry snaps back to the nearest allowed value right in the box.
function numInput(value, onChange, { min = 1, max = 9999, step = 1, width = 64 } = {}) {
  return h('input', { type: 'number', value: String(value), min: String(min), max: String(max), step: String(step), style: `width:${width}px`, onChange: (e) => {
    let v = Number(e.target.value);
    if (!Number.isFinite(v) || e.target.value === '') v = Number(value);
    v = step >= 1 ? Math.round(v) : Math.round(v / step) * step;
    v = Math.min(max, Math.max(min, Number(v.toFixed(2))));
    e.target.value = String(v);
    onChange(v);
  } });
}

// ---- Recording presets -------------------------------------------------------
function presetBar(busy) {
  const list = settings.presets || [];
  const active = findPreset(list, settings.activePreset);
  const edited = presetChanged(active, snap.style, snap.options);
  if (ui.presetNaming !== null) {
    const saveBtn = h('button', { class: 'btn sm primary', onClick: savePreset }, findPreset(list, ui.presetNaming) ? 'Replace' : 'Save');
    const input = h('input', { type: 'text', value: ui.presetNaming, placeholder: 'Preset name', maxlength: '40', style: 'flex:1;min-width:0',
      onInput: (e) => { ui.presetNaming = e.target.value; saveBtn.textContent = findPreset(list, e.target.value) ? 'Replace' : 'Save'; },
      onKeydown: (e) => { if (e.key === 'Enter') savePreset(); if (e.key === 'Escape') { ui.presetNaming = null; render(true); } } });
    setTimeout(() => input.focus(), 0);
    return h('div', { style: 'margin-bottom:10px' },
      h('div', { class: 'row' }, input, saveBtn,
        h('button', { class: 'btn sm ghost', onClick: () => { ui.presetNaming = null; render(true); } }, 'Cancel')),
      h('div', { class: 'small faint', style: 'margin-top:4px' }, 'Saves the style, pre-roll, punch method, auto-continue and line length.'));
  }
  return h('div', { class: 'row', style: 'margin-bottom:10px' },
    h('span', { class: 'muted small' }, 'Preset'),
    choice('preset', active ? active.name : '', [{ value: '', label: 'Custom' }, ...list.map((p) => ({ value: p.name, label: p === active && edited ? `${p.name} (edited)` : p.name }))], (v) => applyPreset(v), { disabled: busy, style: 'flex:1;min-width:0' }),
    h('button', { class: 'btn sm', disabled: busy, onClick: () => { ui.presetNaming = active ? active.name : ''; render(true); } }, 'Save'),
    active ? h('button', { class: `btn sm ${ui.confirmDelete === active.name ? 'danger' : 'ghost'}`, disabled: busy, title: `Delete "${active.name}"`, onClick: deletePreset }, ui.confirmDelete === active.name ? 'Sure? Delete' : 'Delete') : null);
}

async function applyPreset(name) {
  const p = findPreset(settings.presets, name);
  if (!p) {
    await save({ activePreset: null });
    render(true);
    return;
  }
  const options = { ...settings.options, ...p.options };
  await save({ options, activePreset: p.name });
  session.setOptions(options);
  session.setStyle(p.style);
  render(true);
}

async function savePreset() {
  const name = cleanName(ui.presetNaming);
  if (!name) return;
  const preset = capturePreset(name, snap.style, settings.options);
  ui.presetNaming = null;
  await save({ presets: upsertPreset(settings.presets, preset), activePreset: preset.name });
  render(true);
}

// Two clicks to delete, so a stray click can't throw away a saved preset.
async function deletePreset() {
  if (ui.confirmDelete !== settings.activePreset) {
    ui.confirmDelete = settings.activePreset;
    render(true);
    setTimeout(() => { if (ui.confirmDelete) { ui.confirmDelete = null; render(true); } }, 4000);
    return;
  }
  ui.confirmDelete = null;
  await save({ presets: removePreset(settings.presets, settings.activePreset), activePreset: null });
  render(true);
}

function oneTakeControls() {
  const s = snap;
  return h('div', { class: 'row wrap', style: 'margin-top:10px' },
    h('span', { class: 'muted small' }, 'Start at bar'),
    numInput(s.takeStartBar, (v) => session.setTakeStartBar(v)),
    h('button', { class: 'btn sm', onClick: () => session.usePlayheadForStart() }, 'Use playhead'),
    h('span', { class: 'small faint' }, 'Records until you stop.'));
}

function punchControls() {
  const s = snap;
  const line = s.selectedLine !== null ? s.lines[s.selectedLine] : null;
  return h('div', { style: 'margin-top:10px;display:flex;flex-direction:column;gap:8px' },
    line && line.kind === 'line' ? h('div', { class: 'small' }, 'Line: ', h('b', {}, `"${line.text}"`)) : h('div', { class: 'small faint' }, 'Tip: tap a line in Lyrics to punch that line.'),
    h('div', { class: 'row wrap' },
      h('span', { class: 'muted small' }, 'Bars'),
      numInput(s.punch.inBar, (v) => session.setPunch(v, Math.max(v + 1, s.punch.outBar))),
      h('span', { class: 'muted small' }, 'to'),
      numInput(s.punch.outBar, (v) => session.setPunch(s.punch.inBar, v)),
      h('span', { class: 'muted small' }, 'Pre-roll'),
      numInput(s.options.preRollBars, (v) => setOption('preRollBars', v), { min: 0, max: 8, width: 52 }),
      h('span', { class: 'small faint' }, 'bar(s)')));
}

async function setOption(key, value) {
  const options = { ...settings.options, [key]: value };
  await save({ options });
  session.setOptions(options);
}

const linkText = (st) => `App to FL: ${st.sent} sent · FL to app: ${st.received} received · FL heard ${st.flHeard}`;

function portChecks() {
  const p = ui.ports;
  const connected = snap?.daw.connected;
  const st = adapter?.stats;
  const diag = adapter?.diagnosis?.();
  const seen = adapter?.listPorts?.() || { inputs: [], outputs: [] };
  const oldScript = connected && st?.script && st.script !== SCRIPT_VERSION;
  return h('div', { style: 'display:flex;flex-direction:column;gap:4px' },
    h('div', { class: `check ${p.toFl ? 'ok' : 'bad'}` }, h('span', { class: 'dot' }), `MIDI port "${settings.midiPorts.toFl}" ${p.toFl ? 'found' : 'not found'}`),
    h('div', { class: `check ${p.fromFl ? 'ok' : 'bad'}` }, h('span', { class: 'dot' }), `MIDI port "${settings.midiPorts.fromFl}" ${p.fromFl ? 'found' : 'not found'}`),
    st ? h('div', { class: `check ${st.received ? 'ok' : 'bad'}` }, h('span', { class: 'dot' }), h('span', { 'data-live': 'link' }, linkText(st))) : null,
    h('div', { class: `check ${connected ? 'ok' : 'bad'}` }, h('span', { class: 'dot' }), connected ? `Connected: ${snap.daw.version || 'FL Studio'}` : 'FL Studio script not answering yet'),
    diag && !diag.ok ? h('div', { class: 'small', style: 'color:var(--warn);margin-top:4px;user-select:text' }, diag.text) : null,
    oldScript ? h('div', { class: 'small', style: 'color:var(--warn)' }, `FL is running an older script (v${st.script}). Click "Install it for me", then restart FL Studio.`) : null,
    st?.sendError ? h('div', { class: 'small', style: 'color:var(--warn)' }, `Send error: ${st.sendError}`) : null,
    !connected && st ? h('details', { class: 'small faint', style: 'margin-top:4px', open: true },
      h('summary', { style: 'cursor:pointer' }, 'MIDI ports AutioEngineer can see'),
      h('div', {}, `Outputs: ${seen.outputs.join(', ') || 'none'}`),
      h('div', {}, `Inputs: ${seen.inputs.join(', ') || 'none'}`)) : null);
}

// ---- Engineer tab: say what you want, see the plan, undo any move -------------
function openEngineer() {
  ui.tab = 'engineer';
  ui.chatFocus = true;
  setMode('panel');
}

async function sendChat(text) {
  if (!text.trim() || (engineer.busy && !/^\s*(stop|cut)\s*$/i.test(text))) return;
  ui.chatDraft = '';
  ui.tab = 'engineer';
  await engineer.tell(text);
}

function engineerTab() {
  if (!engineer) return h('div', { class: 'card muted' }, 'The Engineer works with FL Studio for now. Pick FL Studio in Settings.');
  const e = engineer.snapshot();
  const input = h('textarea', { class: 'chat-input', rows: '2', maxlength: '2000', placeholder: 'Tell me what you want…', value: ui.chatDraft,
    onInput: (ev) => { ui.chatDraft = ev.target.value; },
    onFocus: () => { ui.chatFocus = true; },
    onBlur: () => { if (!rebuilding) ui.chatFocus = false; },
    onKeydown: (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        sendChat(ui.chatDraft);
      }
    } });
  const undoable = e.log.filter((l) => l.state === 'done').length;
  return [
    e.messages.length
      ? h('div', { class: 'chat', 'data-scroll': 'chat' }, e.messages.map((m) => h('div', { class: `msg ${m.from} ${m.bad ? 'bad' : ''}` },
        h('div', {}, m.text),
        m.plan ? h('div', { class: 'plan' },
          h('ol', {}, m.plan.map((p) => h('li', {}, p.text, p.lines.length ? h('div', { class: 'plan-lines' }, p.lines.map((l) => h('div', {}, l))) : null))),
          m.planState === 'waiting' ? h('div', { class: 'row' },
            h('button', { class: 'btn sm primary', disabled: e.busy, onClick: () => engineer.approve(m.id) }, 'Do it'),
            h('button', { class: 'btn sm ghost', disabled: e.busy, onClick: () => engineer.dismiss(m.id) }, 'No thanks'))
            : h('div', { class: 'small muted' }, m.planState === 'done' ? 'Approved' : 'Skipped')) : null)),
      e.busy ? h('div', { class: 'msg ae muted' }, 'Working on it…') : null)
      : h('div', { class: 'card' },
        h('h3', {}, 'Your engineer'),
        h('div', { class: 'small muted', style: 'margin-bottom:8px' }, 'Say it in your own words. Clear asks happen right away, and suggestions wait for your yes. Every move can be undone.'),
        h('div', { class: 'row wrap' }, ['My vocal feels buried', 'Turn the beat way down', 'Make a dark trap beat in F minor', 'Check my mix', 'Punch me in at bar 9 for 2 bars'].map((x) => h('button', { class: 'btn sm', onClick: () => sendChat(x) }, x)))),
    voiceBar(),
    h('div', { class: 'chat-box' }, input,
      h('button', { class: 'btn primary', disabled: e.busy, onClick: () => sendChat(ui.chatDraft) }, 'Send')),
    engineer.lastPattern ? h('button', { class: 'btn sm', disabled: e.busy, onClick: () => sendChat('play the pattern') }, 'Play the pattern') : null,
    e.log.length ? h('details', { class: 'card', open: ui.logOpen, onToggle: (ev) => { ui.logOpen = ev.target.open; } },
      h('summary', { class: 'small' }, `What I changed (${undoable})`),
      h('div', { class: 'list', style: 'margin-top:8px' }, [...e.log].reverse().map((l) => h('div', { class: `item ${l.state === 'undone' ? 'off' : ''}` },
        h('div', { class: 'main small' }, l.text),
        l.state === 'undone' ? h('span', { class: 'small muted' }, 'Undone')
          : h('button', { class: 'btn sm', disabled: e.busy, onClick: () => engineer.undoFromLog(l.id) }, 'Undo'))))) : null,
  ];
}

// The microphone switch and what Autio thinks is going on.
function voiceBar() {
  return h('div', { class: 'voice-bar' },
    h('button', { class: `btn sm ${voice.on ? 'primary' : ''}`, onClick: () => toggleVoice(!voice.on) }, icon('mic'), voice.on ? 'Listening is on' : 'Talk to Autio'),
    voice.on ? h('span', { class: 'small', 'data-voice': voice.status }, voice.status) : null,
    voice.error || (voice.on && voice.micError && voice.from !== 'fl') ? h('div', { class: 'small', style: 'color:var(--warn);flex-basis:100%' }, voice.error || voice.micError) : null,
    voice.on && !engineer.messages.length ? h('div', { class: 'small muted', style: 'flex-basis:100%' }, 'Start with the name: "Autio, turn my vocal up." It stays out of the way while you rap, sing or talk to someone else.') : null);
}

const LESSONS = [['talking', 'Talk', 'Talk like you would to a friend.'], ['rapping', 'Rap', 'Play the beat and rap a verse.'], ['singing', 'Sing', 'Play the beat and sing a hook.']];

function voiceCard() {
  const taught = settings.voice.taught || {};
  const l = voice.lesson;
  return h('div', { class: 'card' },
    h('h3', {}, 'Talking to Autio'),
    h('div', { class: 'small muted' }, 'Say "Autio" first, or "engineer". It listens on the mic you record with. The sound stays on this computer and is never saved.'),
    h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'small' }, 'Listen'), h('div', { class: 'spacer' }),
      h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: voice.on, onChange: (e) => toggleVoice(e.target.checked) }), h('span'))),
    voice.on ? h('div', { class: 'small muted', style: 'margin-top:4px' }, voice.from === 'fl' ? 'Hearing you through FL Studio (the Bridge on your vocal insert).' : voice.from === 'windows' ? 'Hearing you through the Windows microphone.' : 'No sound from a microphone yet.') : null,
    voice.on && voice.mics?.length ? h('div', { class: 'kv', style: 'margin-top:8px' }, h('label', {}, 'Windows mic'), choice('voiceMic', settings.voice.deviceId || 'default', voice.mics, async (v) => {
      await save({ voice: { ...settings.voice, deviceId: v === 'default' ? '' : v } });
      await voice.stop();
      await voice.start(settings.voice);
      render(true);
    })) : null,
    voice.on ? h('div', { style: 'margin-top:10px' },
      h('div', { class: 'small' }, 'Teach it your voice, 12 seconds each, so it knows your rapping from your talking:'),
      h('div', { class: 'row wrap', style: 'margin-top:6px' }, LESSONS.map(([kind, label]) => h('button', { class: 'btn sm', disabled: Boolean(l), onClick: () => teach(kind) }, taught[kind]?.length ? `${label} (done)` : label)),
        settings.voice.taught ? h('button', { class: 'btn sm ghost', disabled: Boolean(l), onClick: () => saveTaught(null) }, 'Forget my voice') : null),
      l ? h('div', { class: 'small', style: 'margin-top:6px' }, `${LESSONS.find(([k]) => k === l.kind)[2]} ${l.left}`) : null,
      ui.lessonMsg ? h('div', { class: 'small muted', style: 'margin-top:6px' }, ui.lessonMsg) : null) : null);
}

async function saveTaught(taught) {
  await save({ voice: { ...settings.voice, taught } });
  ae.voiceTaught(taught);
  render(true);
}

async function teach(kind) {
  ui.lessonMsg = '';
  const rows = await voice.teach(kind);
  if (!rows) return;
  if (rows.length < 3) ui.lessonMsg = 'I didn\'t hear enough that time. Try again, and keep going until it reaches 0.';
  else {
    ui.lessonMsg = 'Got it.';
    await saveTaught({ ...settings.voice.taught, [kind]: rows });
  }
  render(true);
}

function aiCard() {
  return h('div', { class: 'card' },
    h('h3', {}, 'Autio'),
    h('div', { class: 'row' }, h('span', { class: 'pill ok' }, 'On'), h('span', { class: 'small muted' }, 'AutioEngineer\'s own AI. Free to use, works offline.')),
    h('div', { class: 'small faint', style: 'margin-top:8px' }, 'It runs on this computer. What you type, your lyrics and your project never leave it.'));
}

// ---- Takes tab --------------------------------------------------------------
function takesTab() {
  const s = snap;
  if (!s.takes.length) return h('div', { class: 'card muted' }, 'No takes yet. Every take is kept and labeled here, and marked in FL Studio\'s playlist as "AE T1", "AE T2" and so on.');
  const pill = { new: ['pill', 'New'], kept: ['pill ok', 'Kept'], redo: ['pill warn', 'Redo'] };
  return [
    h('div', { class: 'small muted' }, 'Nothing is ever deleted. "Redo" just flags a take; the audio stays in FL Studio.'),
    h('div', { class: 'list' }, [...s.takes].reverse().map((t) => h('div', { class: 'item' },
      h('div', { class: 'main' },
        h('div', { class: 'name' }, t.label),
        h('div', { class: 'sub' }, `${t.tracks || ''}${t.double ? ' · double' : ''}${t.reason === 'end' ? ' · reached punch-out' : ''}`)),
      h('span', { class: pill[t.status]?.[0] || 'pill' }, pill[t.status]?.[1] || t.status),
      choice(`take-${t.id}`, t.status, ['new', 'kept', 'redo'].map((v) => ({ value: v, label: pill[v][1] })), (v) => session.mark(t.id, v), { cls: 'small' })))),
    h('div', { class: 'card small muted' }, 'Suggested comps (best line from each take, judged on pitch, timing, noise and energy) need to hear the audio, so they arrive with the Bridge plugin.'),
  ];
}

// ---- Lyrics tab -------------------------------------------------------------
function lyricsTab() {
  const s = snap;
  if (ui.lyricsEdit || !s.lines.length) {
    const ta = h('textarea', { class: 'lyrics', placeholder: '[Verse 1]\n@9 First line of the verse\nSecond line (adlib)\nThird line [double]\n\n[Hook]\n@17 The hook goes here', value: settings.lyricsText || '' });
    return [
      h('div', { class: 'small muted' }, 'Paste or type lyrics. ', h('code', {}, '[Hook]'), ' starts a section, ', h('code', {}, '@9'), ' sets the bar, ', h('code', {}, '(adlib)'), ' and ', h('code', {}, '[double]'), ' tag a line.'),
      ta,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onClick: async () => {
          await save({ lyricsText: ta.value });
          session.setLines(parseLyrics(ta.value));
          ui.lyricsEdit = false;
          render(true);
        } }, 'Save lyrics'),
        s.lines.length ? h('button', { class: 'btn ghost', onClick: () => { ui.lyricsEdit = false; render(true); } }, 'Cancel') : null),
    ];
  }
  const tags = tagSummary(s.lines);
  const stampLine = ui.stamping ? s.lines[ui.stampIndex] : null;
  return [
    h('div', { class: 'row' },
      h('button', { class: 'btn sm', onClick: () => { ui.lyricsEdit = true; render(true); } }, 'Edit'),
      h('button', { class: `btn sm ${ui.stamping ? 'primary' : ''}`, title: 'Play the beat and tap as each line starts', onClick: () => {
        ui.stamping = !ui.stamping;
        ui.stampIndex = nextLineIndex(s.lines, -1);
        render(true);
      } }, ui.stamping ? 'Done syncing' : 'Sync bars'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn sm', onClick: () => { ae.openBooth(); ui.boothOpen = true; } }, icon('booth'), ' Booth')),
    ui.stamping ? h('div', { class: 'card' },
      h('div', { class: 'small muted' }, 'Play the beat in FL Studio. Tap when each line starts.'),
      stampLine ? h('button', { class: 'btn primary big', style: 'margin-top:8px;font-size:15px', onClick: () => {
        session.setLineBar(ui.stampIndex, snap.daw.bar || 1);
        ui.stampIndex = nextLineIndex(snap.lines, ui.stampIndex);
        if (ui.stampIndex < 0) ui.stamping = false;
        persistLyrics();
        render(true);
      } }, `Tap: "${stampLine.text.slice(0, 26)}"`) : h('div', {}, 'All lines synced.')) : null,
    tags.adlib || tags.double ? h('div', { class: 'small muted' }, `${tags.adlib} ad-lib and ${tags.double} double line(s) tagged. FL Studio can't create tracks from a script, so arm your ad-lib or double insert before you punch those.`) : null,
    h('div', { class: 'list' }, s.lines.map((l, i) => {
      if (l.kind === 'section') return h('div', { class: 'item lyric section' }, l.text);
      return h('div', { class: `item lyric ${s.selectedLine === i ? 'sel' : ''}`, onClick: () => session.selectLine(i), title: 'Tap to punch this line' },
        h('input', { class: 'barbox', type: 'number', min: '1', placeholder: 'bar', value: l.bar ? String(l.bar) : '', onClick: (e) => e.stopPropagation(), onChange: (e) => { session.setLineBar(i, Number(e.target.value) || null); persistLyrics(); } }),
        h('div', { class: 'main' }, h('span', {}, l.text), (l.tags || []).map((t) => h('span', { class: 'tag' }, t === 'adlib' ? 'ad-lib' : t))),
        h('button', { class: 'btn sm ghost', title: 'Set this line to the playhead bar', onClick: (e) => { e.stopPropagation(); session.setLineBar(i, snap.daw.bar || 1); persistLyrics(); } }, 'Here'));
    })),
  ];
}

function persistLyrics() {
  const text = serializeLyrics(session.lines);
  save({ lyricsText: text });
}

// ---- Plugins tab ------------------------------------------------------------
async function runScan() {
  ui.scanning = true;
  ui.scanProgress = { step: 0, steps: 1, label: 'Starting scan…' };
  render(true);
  try {
    ui.scan = await ae.scanPlugins();
  } finally {
    ui.scanning = false;
    ui.scanProgress = null;
    render(true);
  }
}

async function runTests(force) {
  ui.testing = true;
  ui.testMsg = '';
  ui.testProgress = { step: 0, steps: 1, label: 'Starting the sandbox test…' };
  render(true);
  try {
    const r = await ae.testPlugins({ force });
    if (r?.ok) ui.scan = r.scan;
    else ui.testMsg = r?.error || 'The test did not run.';
  } finally {
    ui.testing = false;
    ui.testProgress = null;
    render(true);
  }
}

function pluginsTab() {
  const scan = ui.scan;
  const out = [];
  out.push(h('div', { class: 'row' },
    h('button', { class: 'btn primary sm', disabled: ui.scanning || ui.testing, onClick: runScan }, ui.scanning ? 'Scanning…' : scan ? 'Rescan' : 'Scan plugins'),
    scan ? h('button', { class: 'btn sm', disabled: ui.scanning || ui.testing, title: 'Loads each VST3 in its own sandbox process to see if it really works', onClick: () => runTests(false) }, ui.testing ? 'Testing…' : 'Test plugins') : null,
    scan ? h('span', { class: 'small muted' }, `Last scan ${new Date(scan.scannedAt).toLocaleString()}`) : null));
  if (ui.testMsg) out.push(h('div', { class: 'small', style: 'color:var(--warn)' }, ui.testMsg));
  if (ui.scanProgress || ui.testProgress) {
    const p = ui.scanProgress || ui.testProgress;
    out.push(h('div', {}, h('div', { class: 'progress' }, h('div', { style: `width:${Math.round((p.step / p.steps) * 100)}%` })), h('div', { class: 'small faint', style: 'margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, p.label)));
  }
  if (!scan) {
    out.push(h('div', { class: 'card muted' }, 'Scans your VST3, VST2, CLAP and AAX folders plus FL Studio\'s own plugin list, then tells you what AutioEngineer can use.'));
    return out;
  }
  const labels = { all: 'All', 'works-full': 'Works fully', 'works-basic': 'Works (basic)', 'not-supported': 'Not supported', crashed: 'Crashed in test' };
  out.push(h('div', { class: 'row wrap' }, Object.entries(labels).map(([id, name]) => {
    const n = id === 'all' ? scan.plugins.length : scan.counts[id] || 0;
    return h('button', { class: `pill ${id === 'all' ? '' : `st-${id}`}`, style: `border:1px solid ${ui.pluginFilter === id ? 'var(--text)' : 'transparent'};cursor:pointer`, onClick: () => { ui.pluginFilter = id; render(true); } }, `${name} ${n}`);
  })));
  if (!scan.flDatabaseFound) out.push(h('div', { class: 'small', style: 'color:var(--warn)' }, 'FL Studio\'s plugin list was not found. In FL, open Options > Manage plugins and run "Find plugins", then rescan here.'));
  out.push(h('input', { type: 'search', placeholder: 'Search plugins', value: ui.pluginQuery, onInput: (e) => { ui.pluginQuery = e.target.value; renderPluginList(); } }));
  const listEl = h('div', { class: 'list', id: 'plugin-list' });
  out.push(listEl);
  if (scan.libraries?.length) out.push(h('div', { class: 'card small' }, h('h3', {}, 'Libraries found'), scan.libraries.map((l) => h('div', { class: 'muted' }, l.name))));
  out.push(h('div', { class: 'small faint' }, '"Use" off hides a plugin from AutioEngineer so it never picks it. It doesn\'t change FL Studio.'));
  queueMicrotask(renderPluginList);
  return out;
}

function renderPluginList() {
  const el = document.getElementById('plugin-list');
  if (!el || !ui.scan) return;
  const q = ui.pluginQuery.toLowerCase();
  const disabled = new Set(settings.disabledPlugins);
  const rows = ui.scan.plugins.filter((p) => (ui.pluginFilter === 'all' || p.status === ui.pluginFilter) && (!q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)));
  const shown = rows.slice(0, 300);
  el.replaceChildren(...shown.map((p) => {
    const off = disabled.has(p.id);
    return h('div', { class: `item ${off ? 'off' : ''}` },
      h('div', { class: 'main' },
        h('div', { class: 'name', title: p.path || '' }, p.name, h('span', { class: 'tag' }, (p.format || '').toUpperCase())),
        h('div', { class: 'sub' }, p.category),
        h('div', { class: 'sub', style: 'margin-top:3px' }, h('span', { class: `pill st-${p.status}`, style: 'font-size:11px;padding:1px 7px;margin-right:6px' }, ({ 'works-full': 'Works fully', 'works-basic': 'Works (basic)', 'not-supported': 'Not supported', crashed: 'Crashed in test' })[p.status]), p.reason)),
      h('label', { class: 'switch', title: off ? 'Hidden from AutioEngineer' : 'AutioEngineer may use this' },
        h('input', { type: 'checkbox', checked: !off, onChange: async (e) => {
          const set = new Set(settings.disabledPlugins);
          if (e.target.checked) set.delete(p.id);
          else set.add(p.id);
          await save({ disabledPlugins: [...set] });
          renderPluginList();
        } }),
        h('span')));
  }), rows.length > shown.length ? h('div', { class: 'small faint' }, `${rows.length - shown.length} more. Search to narrow it down.`) : '');
}

// ---- Settings tab -----------------------------------------------------------
function settingsTab() {
  const o = settings.options;
  const daw = DAWS.find((d) => d.id === settings.activeDaw);
  return [
    h('div', { class: 'card' },
      h('h3', {}, 'DAW'),
      h('div', { class: 'row' }, h('b', {}, daw ? daw.name : 'None'), h('div', { class: 'spacer' }),
        h('button', { class: 'btn sm', onClick: () => { ui.setupStep = 'daw'; setMode('setup'); } }, 'Change DAW')),
      settings.dawIds.length > 1 ? h('div', { class: 'row wrap', style: 'margin-top:8px' }, h('span', { class: 'small muted' }, 'Switch:'),
        settings.dawIds.map((id) => h('button', { class: `btn sm ${id === settings.activeDaw ? 'primary' : ''}`, onClick: async () => { await save({ activeDaw: id }); await startSession(); render(true); } }, DAWS.find((d) => d.id === id)?.name || id))) : null,
      h('div', { class: 'small muted', style: 'margin-top:8px' }, `Supported FL Studio versions: ${FL_SUPPORTED.map((v) => v.label.replace('FL Studio ', '')).reverse().join(', ')}.`)),
    settings.activeDaw === 'fl' && !settings.simulator ? h('div', { class: 'card' }, h('h3', {}, 'FL Studio connection'), portChecks(), flSetupSteps(true)) : null,
    aiCard(),
    engineer ? voiceCard() : null,
    h('div', { class: 'card' },
      h('h3', {}, 'Recording'),
      h('div', { class: 'kv' },
        h('label', {}, 'Pre-roll bars'), numInput(o.preRollBars, (v) => setOption('preRollBars', v), { min: 0, max: 8 }),
        h('label', {}, 'Beats per bar'), numInput(o.beatsPerBar, (v) => setOption('beatsPerBar', v), { max: 16 }),
        h('label', {}, 'Punch method'), choice('punchMethod', o.punchMethod, [{ value: 'dropin', label: 'Drop in on the line' }, { value: 'preroll', label: 'Record the pre-roll too' }], (v) => setOption('punchMethod', v)),
        h('label', {}, 'Default line length'), numInput(o.defaultLineBars, (v) => setOption('defaultLineBars', v), { max: 16 }),
        h('label', {}, 'Auto-continue'), h('div', { class: 'row' }, numInput(o.autoContinueSec, (v) => setOption('autoContinueSec', v), { min: 0, max: 60 }), h('span', { class: 'small muted' }, 'seconds (0 = wait for me)')))),
    h('div', { class: 'card' },
      h('h3', {}, 'Booth view'),
      h('div', { class: 'kv' },
        h('label', {}, 'Seconds per line'), numInput(settings.booth.secondsPerLine, async (v) => { await save({ booth: { ...settings.booth, secondsPerLine: v } }); sendBooth(); }, { max: 30 }),
        h('label', {}, 'Text size'), numInput(settings.booth.fontScale, async (v) => { await save({ booth: { ...settings.booth, fontScale: v } }); sendBooth(); }, { min: 0.5, max: 3, step: 0.1 })),
      h('div', { class: 'small faint', style: 'margin-top:6px' }, 'The booth follows bar numbers on your lyric lines. Lines without bars scroll on a timer while recording.')),
    h('div', { class: 'card' },
      h('h3', {}, 'Simulator'),
      h('div', { class: 'row' }, h('span', { class: 'small' }, 'Try AutioEngineer without FL Studio'), h('div', { class: 'spacer' }),
        h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: settings.simulator, onChange: async (e) => { await save({ simulator: e.target.checked }); await startSession(); render(true); } }), h('span')))),
    h('div', { class: 'card small muted' }, h('h3', {}, 'Hotkeys'), hotkeyLine(), appInfo?.hotkeys?.failed?.length ? h('div', { style: 'color:var(--warn)' }, `Could not register: ${appInfo.hotkeys.failed.join(', ')} (another app uses them).`) : null),
    h('div', { class: 'row' },
      h('button', { class: 'btn sm ghost', onClick: async () => { await save({ setupDone: false }); ui.setupStep = 'welcome'; setMode('setup'); } }, 'Run first-time setup again'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn sm', onClick: () => ae.quit() }, 'Quit AutioEngineer')),
    h('div', { class: 'small faint' }, `AutioEngineer ${appInfo?.version || ''} prototype`),
  ];
}

// ---------------------------------------------------------------------------
// first-run setup
// ---------------------------------------------------------------------------
function setupView() {
  const step = ui.setupStep;
  let body;
  let footer;
  if (step === 'welcome') {
    body = [
      h('div', { class: 'brand', style: 'font-size:15px' }, 'Autio', h('em', {}, 'Engineer')),
      h('h1', {}, "Let's set up your studio."),
      h('p', { class: 'muted' }, 'AutioEngineer sits on top of your DAW and runs the session with you: it arms, rolls back, punches in and keeps every take, at your pace.'),
      h('p', { class: 'muted' }, 'Setup takes about 3 minutes. Your DAW always does the recording, so nothing is lost if AutioEngineer closes.'),
    ];
    footer = [h('div', { class: 'spacer' }), h('button', { class: 'btn primary', onClick: () => { ui.setupStep = 'daw'; render(true); } }, 'Get started')];
  } else if (step === 'daw') {
    const detected = new Set(ui.detected.map((d) => d.id));
    const chosen = new Set(settings.dawIds);
    body = [
      h('h1', {}, 'Which DAW do you use?'),
      h('p', { class: 'muted' }, detected.size ? 'We found these on your computer and picked them for you. Pick as many as you use; you can change this later in Settings.' : 'Pick the DAWs you use. You can change this later in Settings.'),
      h('div', { class: 'daw-grid' }, DAWS.filter((d) => !d.mac || appInfo.platform === 'darwin' || d.id === 'logic').map((d) => h('button', {
        class: `daw ${chosen.has(d.id) ? 'on' : ''}`,
        onClick: async () => {
          if (chosen.has(d.id)) chosen.delete(d.id);
          else chosen.add(d.id);
          await save({ dawIds: [...chosen] });
          render(true);
        },
      },
      h('div', { class: 'logo', style: `background:${d.color}` }, d.short),
      h('div', {}, h('div', { class: 'nm' }, d.name), h('div', { class: 'lv' }, d.level === 'full' ? 'Full control' : d.id === 'logic' ? 'Full control next' : 'Basic mode, coming soon')),
      detected.has(d.id) ? h('span', { class: 'badge' }, 'Installed') : null))),
    ];
    const first = settings.dawIds[0];
    footer = [
      h('button', { class: 'btn ghost', onClick: () => { ui.setupStep = 'welcome'; render(true); } }, 'Back'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn primary', disabled: !first, onClick: async () => {
        const active = settings.dawIds.includes('fl') ? 'fl' : first;
        await save({ activeDaw: active });
        ui.setupStep = 'connect';
        if (!ui.scan && !ui.scanning) runScan(); // runs in the background
        render(true);
      } }, 'Continue'),
    ];
  } else if (step === 'connect') {
    const isFl = settings.activeDaw === 'fl';
    body = isFl ? [
      h('h1', {}, 'Connect FL Studio'),
      h('p', { class: 'muted' }, 'One-time setup. AutioEngineer talks to FL Studio through two virtual MIDI ports and a small script.'),
      flSetupSteps(false),
      h('div', { class: 'card' }, h('h3', {}, 'Connection'), portChecks(),
        h('div', { class: 'row', style: 'margin-top:10px' },
          h('button', { class: 'btn sm', onClick: async () => { if (!session) await startSession(); adapter?.bindPorts?.(); adapter?.sayHello?.(); setTimeout(() => render(true), 600); render(true); } }, 'Test connection'),
          h('button', { class: 'btn sm ghost', onClick: async () => { await save({ simulator: true }); await startSession(); render(true); } }, 'Skip: use the simulator'))),
      scanStatus(),
    ] : [
      h('h1', {}, `${DAWS.find((d) => d.id === settings.activeDaw)?.name}: Basic mode is next`),
      h('p', { class: 'muted' }, 'This prototype controls FL Studio. Basic mode (Mackie Control plus the Bridge plugin) for every other DAW comes in a later build, and Logic Pro gets full control right after FL Studio.'),
      h('p', { class: 'muted' }, 'You can still look around with the simulator.'),
      scanStatus(),
    ];
    footer = [
      h('button', { class: 'btn ghost', onClick: () => { ui.setupStep = 'daw'; render(true); } }, 'Back'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn primary', onClick: async () => {
        if (!isFl) await save({ simulator: true });
        await save({ setupDone: true });
        if (!session || !isFl) await startSession();
        ui.setupStep = 'welcome';
        ui.tab = 'session';
        setMode('panel');
      } }, snap?.daw.connected || !isFl || settings.simulator ? 'Done' : 'Finish later'),
    ];
  }
  return h('div', { class: 'shell setup' },
    h('div', { class: 'drag', style: 'height:14px', onMousedown: draggable() }),
    h('div', { class: 'body', 'data-scroll': `setup:${ui.setupStep}` }, body),
    h('div', { class: 'footer' }, footer));
}

function scanStatus() {
  if (ui.scanning && ui.scanProgress) {
    const p = ui.scanProgress;
    return h('div', { class: 'small muted' }, 'Plugin scan running in the background…', h('div', { class: 'progress', style: 'margin-top:6px' }, h('div', { style: `width:${Math.round((p.step / p.steps) * 100)}%` })));
  }
  if (ui.scan) return h('div', { class: 'small muted' }, `Plugin scan done: ${ui.scan.plugins.length} plugins found. See the Plugins tab.`);
  return null;
}

function showInstall(r) {
  ui.installMsg = r.ok ? `Installed to ${r.paths.join(' and ')}. Restart FL Studio so it finds the script.` : r.error;
  render(true);
}

function flSetupSteps(compact) {
  const mac = appInfo?.platform === 'darwin';
  const p = settings.midiPorts;
  return h('ol', { class: 'steps small', style: compact ? 'margin-top:10px' : '' },
    mac
      ? h('li', {}, h('b', {}, 'Create two MIDI ports. '), 'Open Audio MIDI Setup > Window > Show MIDI Studio > IAC Driver. Tick "Device is online" and add two ports named ', h('code', {}, p.toFl), ' and ', h('code', {}, p.fromFl), '.')
      : h('li', {}, h('b', {}, 'Create two MIDI ports. '), 'Install the free ', h('a', { href: 'https://www.tobias-erichsen.de/software/loopmidi.html', target: '_blank' }, 'loopMIDI'), ', then add two ports named ', h('code', {}, p.toFl), ' and ', h('code', {}, p.fromFl), '.'),
    h('li', {}, h('b', {}, 'Install the FL script. '),
      h('div', { class: 'row wrap', style: 'margin:4px 0' },
        h('button', { class: 'btn sm', onClick: async () => { showInstall(await ae.installFlScript()); } }, 'Install it for me'),
        h('button', { class: 'btn sm ghost', title: "Use this if FL's Options > File > User data folder is somewhere else", onClick: async () => { const r = await ae.pickFlUserData(); if (!r.canceled) showInstall(r); } }, "Pick FL's folder")),
      ui.installMsg ? h('div', { class: 'faint', style: 'user-select:text' }, ui.installMsg) : null),
    h('li', {}, h('b', {}, 'Turn it on in FL Studio. '), 'Restart FL Studio, then open Options > MIDI settings. Under Input, pick ', h('code', {}, p.toFl), ', set Controller type to ', h('b', {}, 'AutioEngineer'), ', click Enable, and give it port number 200. Under Output, pick ', h('code', {}, p.fromFl), ' and give it the same port number, 200.'),
    h('li', {}, h('b', {}, 'Test it. '), 'Click Test connection. All three checks turn purple.'));
}

init();
