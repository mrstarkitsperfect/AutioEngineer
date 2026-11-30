// Booth view: lyrics teleprompter and record light for the artist.
import { lineAtBar } from '../src/core/lyrics.mjs';

const ae = window.ae || { onBoothState: () => {}, boothReady: () => {}, boothAction: () => {} };
const $ = (id) => document.getElementById(id);
let recStartedAt = null;
let last = null;

// Which lyric line should be big right now.
export function currentLine(s, now = Date.now()) {
  const lines = s.lines || [];
  if (!lines.length) return -1;
  const recording = s.phase === 'recording' || s.phase === 'rolling';
  const hasBars = lines.some((l) => l.kind === 'line' && l.bar);
  if (hasBars && (s.daw?.playing || recording)) {
    const i = lineAtBar(lines, s.daw?.bar || 1);
    if (i >= 0) return i;
  }
  if (s.style === 'punch-in' && s.selectedLine !== null && s.selectedLine !== undefined) return s.selectedLine;
  const sung = lines.map((l, i) => (l.kind === 'line' ? i : -1)).filter((i) => i >= 0);
  if (recording && recStartedAt) {
    const per = (s.booth?.secondsPerLine || 4) * 1000;
    return sung[Math.min(sung.length - 1, Math.floor((now - recStartedAt) / per))];
  }
  return s.selectedLine ?? sung[0];
}

function render(s) {
  const recording = s.phase === 'recording' || s.phase === 'rolling';
  if (recording && !recStartedAt) recStartedAt = Date.now();
  if (!recording) recStartedAt = null;
  $('light').className = `light ${recording ? 'rec' : s.phase === 'ready' || s.phase === 'review' ? 'ready' : ''}`;
  const state = $('state');
  state.className = `state ${recording ? 'rec' : s.phase === 'ready' ? 'ready' : ''}`;
  state.textContent = s.phase === 'rolling' ? 'Get ready…' : recording ? 'Recording' : s.status?.title || '';
  $('meta').textContent = `Bar ${s.daw?.bar ?? 1}${s.daw?.tempo ? ` · ${s.daw.tempo} BPM` : ''}`;
  document.documentElement.style.setProperty('--scale', s.booth?.fontScale || 1);

  const box = $('lines');
  const lines = s.lines || [];
  if (!lines.length) {
    box.innerHTML = '<div class="empty">Paste lyrics in the Lyrics tab.</div>';
    return;
  }
  const cur = currentLine(s);
  const from = Math.max(0, cur - 2);
  const to = Math.min(lines.length, from + 6);
  box.replaceChildren(...lines.slice(from, to).map((l, k) => {
    const i = from + k;
    const el = document.createElement('div');
    if (l.kind === 'section') {
      el.className = 'section';
      el.textContent = l.text;
      return el;
    }
    el.className = `line ${i === cur ? 'now' : Math.abs(i - cur) === 1 ? 'near' : ''}`;
    el.textContent = l.text;
    for (const t of l.tags || []) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = t === 'adlib' ? 'ad-lib' : t;
      el.append(tag);
    }
    return el;
  }));
}

if (document.getElementById('lines')) {
  ae.onBoothState((s) => {
    last = s;
    render(s);
  });
  setInterval(() => last && (last.phase === 'recording' || last.phase === 'rolling') && render(last), 250);
  $('go').addEventListener('click', () => ae.boothAction('go'));
  $('redo').addEventListener('click', () => ae.boothAction('redo'));
  window.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') ae.boothAction('go');
    if (e.key.toLowerCase() === 'r') ae.boothAction('redo');
  });
  ae.boothReady();
  if (window.__boothDemo) render(window.__boothDemo);
}
