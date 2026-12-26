// The moves the Engineer can make, in one shared shape. Typed commands (commands.mjs) and
// the AI (autio/) both produce these, and engineer.mjs carries them out.
//
// "go" and the other recording buttons are commands only: the AI can set a take up, but
// it can never start one. The artist's own go is the ok.

import { ROLES } from './beats.mjs';

export const MAX_DB = 12; // biggest single fader move
const MAX_PATTERNS = 4;

const int = (v, lo, hi) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : null);
export const EQ_BANDS = { low: { band: 0, hz: 150, label: 'low end' }, mid: { band: 1, hz: 400, label: 'mids' }, high: { band: 2, hz: 8000, label: 'highs' } };
const SECTION = /^(hook|verse( [1-9])?|bridge|intro|outro|prehook)$/;
const MAX_EQ = 9; // biggest single EQ move, in dB

const text = (v, max) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

function cleanBeat(a) {
  const patterns = (Array.isArray(a.patterns) ? a.patterns : []).slice(0, MAX_PATTERNS).map((p) => ({
    name: text(p?.name, 24) || 'Beat',
    rows: (Array.isArray(p?.rows) ? p.rows : []).filter((r) => ROLES[r?.role]).map((r) => {
      const bySteps = new Map();
      for (const h of Array.isArray(r.hits) ? r.hits : []) {
        const step = Number(h?.step);
        if (!Number.isInteger(step) || step < 0 || step > 15) continue;
        bySteps.set(step, { step, velocity: int(h.velocity, 1, 127) ?? 100, note: int(h.note, 36, 84) });
      }
      return { role: r.role, hits: [...bySteps.values()].sort((x, y) => x.step - y.step) };
    }).filter((r) => r.hits.length),
  })).filter((p) => p.rows.length);
  if (!patterns.length) return null;
  return { type: 'beat', name: text(a.name, 24) || 'Beat', bpm: int(a.bpm, 40, 220), key: text(a.key, 16), patterns };
}

// Returns a safe copy of the action, or null when it makes no sense.
export function cleanAction(a) {
  if (!a || typeof a !== 'object') return null;
  const track = text(a.track, 60);
  switch (a.type) {
    case 'style':
      return ['one-take', 'punch-in'].includes(a.style) ? { type: 'style', style: a.style } : null;
    case 'punch': {
      if (SECTION.test(a.section)) return { type: 'punch', section: a.section };
      const inBar = int(a.inBar, 1, 9998);
      const outBar = int(a.outBar, 2, 9999);
      if (!inBar || (outBar && outBar <= inBar)) return null;
      return { type: 'punch', inBar, outBar };
    }
    case 'start': {
      if (SECTION.test(a.section)) return { type: 'start', section: a.section };
      const bar = int(a.bar, 1, 9999);
      return bar ? { type: 'start', bar } : null;
    }
    case 'preroll': {
      const bars = int(a.bars, 0, 8);
      return bars === null ? null : { type: 'preroll', bars };
    }
    case 'volume': {
      const db = Number(a.db);
      if (!track || !Number.isFinite(db) || db === 0) return null;
      return { type: 'volume', track, db: Math.min(MAX_DB, Math.max(-MAX_DB, Math.round(db * 10) / 10)) };
    }
    case 'pan': {
      const pan = int(a.pan, -100, 100);
      return track && pan !== null ? { type: 'pan', track, pan } : null;
    }
    case 'mute':
    case 'solo':
      return track ? { type: a.type, track, on: a.on !== false } : null;
    case 'eq': {
      const db = Number(a.db);
      if (!track || !EQ_BANDS[a.band] || !Number.isFinite(db) || db === 0) return null;
      return { type: 'eq', track, band: a.band, db: Math.min(MAX_EQ, Math.max(-MAX_EQ, Math.round(db * 10) / 10)), hz: int(a.hz, 30, 16000) || EQ_BANDS[a.band].hz };
    }
    case 'width': {
      const width = int(a.width, -100, 100);
      return track && width !== null ? { type: 'width', track, width } : null;
    }
    case 'knob': {
      // to: what the plugin should read. at: 'max' or 'min'. Otherwise way and size.
      const control = text(a.control, 40);
      const plugin = text(a.plugin, 60);
      if (!control && !plugin) return null;
      const out = { type: 'knob', control, plugin, track: track || null };
      if (a.to !== undefined && Number.isFinite(Number(a.to))) return { ...out, to: Number(a.to), unit: text(a.unit, 10) };
      if (a.at === 'max' || a.at === 'min') return { ...out, at: a.at };
      return { ...out, way: a.way === 'DOWN' ? 'DOWN' : 'UP', size: ['SMALL', 'BIG'].includes(a.size) ? a.size : 'MED' };
    }
    case 'plug': {
      const plugin = text(a.plugin, 60);
      return plugin ? { type: 'plug', plugin, track: track || null, on: a.on !== false } : null;
    }
    case 'getwriter':
      return { type: 'getwriter' };
    case 'pluginfix': // one of the fixes the last look at a plugin came up with
      return typeof a.id === 'string' && a.text ? { type: 'pluginfix', id: a.id, text: text(a.text, 200) } : null;
    case 'tempo': {
      const bpm = Number(a.bpm);
      return bpm >= 40 && bpm <= 250 ? { type: 'tempo', bpm: Math.round(bpm * 10) / 10 } : null;
    }
    case 'beat':
      return cleanBeat(a);
    case 'lyrics': {
      const lines = (Array.isArray(a.lines) ? a.lines : []).map((l) => text(l, 160)).filter(Boolean).slice(0, 32);
      return lines.length ? { type: 'lyrics', section: text(a.section, 30).replace(/[[\]]/g, ''), lines } : null;
    }
    default:
      return null;
  }
}

export function panText(pan) {
  if (!pan) return 'center';
  return `${Math.abs(pan)}% ${pan < 0 ? 'left' : 'right'}`;
}

export const widthText = (w) => (w ? `${Math.abs(w)}% ${w > 0 ? 'wider' : 'narrower'}` : 'normal width');

export const dbText = (db) => `${db > 0 ? '+' : ''}${db} dB`;

export function describeAction(a) {
  switch (a.type) {
    case 'style': return `Switch to ${a.style === 'one-take' ? 'One Take It' : 'Punch-In'}`;
    case 'punch': return a.section ? `Set the punch to the ${a.section}` : a.outBar ? `Set the punch to bars ${a.inBar}-${a.outBar}` : `Set the punch-in to bar ${a.inBar}`;
    case 'start': return `Start the take at ${a.section ? `the ${a.section}` : `bar ${a.bar}`}`;
    case 'preroll': return `Set the pre-roll to ${a.bars} bar${a.bars === 1 ? '' : 's'}`;
    case 'volume': return `${a.track}: ${dbText(a.db)}`;
    case 'pan': return `${a.track}: pan ${panText(a.pan)}`;
    case 'mute': return `${a.on ? 'Mute' : 'Unmute'} ${a.track}`;
    case 'solo': return `${a.on ? 'Solo' : 'Unsolo'} ${a.track}`;
    case 'eq': return `${a.track}: EQ ${dbText(a.db)} around ${a.hz} Hz (${EQ_BANDS[a.band].label})`;
    case 'width': return `${a.track}: ${widthText(a.width)}`;
    case 'knob': {
      const where = [a.plugin, a.track].filter(Boolean).join(' on ');
      const what = [where, a.control].filter(Boolean).join(': ') || 'plugin';
      if (a.to !== undefined) return `${what} to ${a.to}${a.unit ? ` ${a.unit}` : ''}`;
      if (a.at) return `${what} all the way ${a.at === 'max' ? 'up' : 'down'}`;
      return `${what} ${a.way === 'DOWN' ? 'down' : 'up'}${a.size === 'SMALL' ? ' a little' : a.size === 'BIG' ? ' a lot' : ''}`;
    }
    case 'plug': return `Turn ${a.on ? 'on' : 'off'} ${a.plugin}${a.track ? ` on ${a.track}` : ''}`;
    case 'pluginfix': return a.text;
    case 'getwriter': return 'Download the lyric writer (2.5 GB, once)';
    case 'tempo': return `Set the project tempo to ${a.bpm} BPM`;
    case 'beat': return `Write ${a.patterns.length} pattern${a.patterns.length === 1 ? '' : 's'} for "${a.name}": ${a.patterns.map((p) => p.name).join(', ')}`;
    case 'lyrics': return `Add ${a.lines.length} line${a.lines.length === 1 ? '' : 's'} to the lyric sheet${a.section ? ` under [${a.section}]` : ''}`;
    default: return a.type;
  }
}
