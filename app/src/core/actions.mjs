// The moves the Engineer can make, in one shared shape. Typed commands (commands.mjs) and
// the AI (brain.mjs) both produce these, and engineer.mjs carries them out.
//
// "go" and the other recording buttons are commands only: the AI can set a take up, but
// it can never start one. The artist's own go is the ok.

import { ROLES } from './beats.mjs';

export const MAX_DB = 12; // biggest single fader move
const MAX_PATTERNS = 4;

const int = (v, lo, hi) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : null);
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
      const inBar = int(a.inBar, 1, 9998);
      const outBar = int(a.outBar, 2, 9999);
      if (!inBar || (outBar && outBar <= inBar)) return null;
      return { type: 'punch', inBar, outBar };
    }
    case 'start': {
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

export const dbText = (db) => `${db > 0 ? '+' : ''}${db} dB`;

export function describeAction(a) {
  switch (a.type) {
    case 'style': return `Switch to ${a.style === 'one-take' ? 'One Take It' : 'Punch-In'}`;
    case 'punch': return a.outBar ? `Set the punch to bars ${a.inBar}-${a.outBar}` : `Set the punch-in to bar ${a.inBar}`;
    case 'start': return `Start the take at bar ${a.bar}`;
    case 'preroll': return `Set the pre-roll to ${a.bars} bar${a.bars === 1 ? '' : 's'}`;
    case 'volume': return `${a.track}: ${dbText(a.db)}`;
    case 'pan': return `${a.track}: pan ${panText(a.pan)}`;
    case 'mute': return `${a.on ? 'Mute' : 'Unmute'} ${a.track}`;
    case 'solo': return `${a.on ? 'Solo' : 'Unsolo'} ${a.track}`;
    case 'beat': return `Write ${a.patterns.length} pattern${a.patterns.length === 1 ? '' : 's'} for "${a.name}": ${a.patterns.map((p) => p.name).join(', ')}`;
    case 'lyrics': return `Add ${a.lines.length} line${a.lines.length === 1 ? '' : 's'} to the lyric sheet${a.section ? ` under [${a.section}]` : ''}`;
    default: return a.type;
  }
}
