// Finding the control someone means on any plugin, and the position that gives what they asked for.
// Works from the names and readings the plugin itself shows, so it needs no list of plugins.
//   control: { index, name, value (0-1), text }

import { CONCEPTS } from './guide.mjs';

const plain = (s) => String(s || '').toLowerCase().replace(/([a-z])(\d)/g, '$1 $2').replace(/[^a-z0-9%]+/g, ' ').trim();
const words = (s) => plain(s).split(' ').filter(Boolean);

// "1.2 kHz" -> { n: 1200, unit: 'hz' }. Seconds become ms.
export function reading(text) {
  const t = String(text ?? '');
  if (/-\s*(inf|oo|∞)/i.test(t)) return { n: -200, unit: 'db' };
  const m = /([-+]?\d+(?:[.,]\d+)?)\s*(khz|hz|k|ms|sec|s|db|%)?(?![a-z])/i.exec(t);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  const u = (m[2] || '').toLowerCase();
  if (u === 'khz' || u === 'k') return { n: n * 1000, unit: 'hz' };
  if (u === 's' || u === 'sec') return { n: n * 1000, unit: 'ms' };
  return { n, unit: u };
}

// Which idea of ours is this word? "wetness" -> mix
export function conceptOf(said) {
  const s = plain(said);
  if (!s) return null;
  return Object.keys(CONCEPTS).find((k) => CONCEPTS[k].said.test(s)) || null;
}

const NOT_KNOBS = /^(midi|cc ?\d|bypass|reserved|unused|param(eter)? ?\d*$|preset|program)/i;

// Best control for what was said. -> { control } or { error }
export function findControl(controls, said) {
  const list = controls.filter((c) => c.name?.trim() && !NOT_KNOBS.test(c.name));
  const want = words(said);
  if (!list.length) return { error: 'That plugin doesn\'t share its controls, so I can\'t turn them. It\'s up to the plugin\'s maker.' };
  if (!want.length) return { error: 'Which control?' };
  const concept = CONCEPTS[conceptOf(said)];
  let best = null;
  for (const c of list) {
    const have = words(c.name);
    let score = 0;
    if (have.join(' ') === want.join(' ')) score = 100;
    else if (want.every((w) => have.includes(w))) score = 80;
    else if (concept) {
      const at = concept.names.findIndex((re) => re.test(plain(c.name)));
      if (at >= 0) score = 70 - at * 5;
    } else if (want.some((w) => w.length > 3 && have.some((h) => h.startsWith(w) || w.startsWith(h) && h.length > 3))) score = 30;
    if (!score) continue;
    // Plain names beat "Band 7 Threshold", the first band beats the last.
    score -= have.length * 1.5 + Number(/\d/.test(c.name)) * 4 + c.index / 1000;
    if (!best || score > best.score) best = { score, control: c };
  }
  if (best) return { control: best.control };
  const some = [...new Set(list.map((c) => c.name.trim()))].slice(0, 8).join(', ');
  return { error: `I don't see "${said}" on it. It has: ${some}${list.length > 8 ? '…' : ''}.` };
}

const STEP = { SMALL: 0.05, MED: 0.12, BIG: 0.25 };

export const nudge = (way, size) => (way === 'DOWN' ? -1 : 1) * (STEP[size] ?? STEP.MED);

// "to 20" on a control that reads in ms, kHz, % ... The unit they said wins.
export function goal(amount, unit, sample) {
  const u = String(unit || '').toLowerCase();
  const shown = reading(sample)?.unit;
  if (/^(khz|k)/.test(u)) return amount * 1000;
  if (/^(s|sec|secs|second|seconds)$/.test(u)) return amount * 1000;
  if (!u && shown === 'hz' && amount < 20) return amount * 1000; // "cutoff to 8" on a filter
  return amount;
}

// Position whose reading is closest to `want`. texts: async (positions[]) => readings[]
export async function aim(want, texts) {
  const read = async (ps) => (await texts(ps)).map((t) => reading(t)?.n ?? null);
  const grid = Array.from({ length: 33 }, (_, i) => i / 32);
  let points = grid;
  let best = null;
  let low = Infinity;
  let high = -Infinity;
  for (let round = 0; round < 3; round++) {
    const got = await read(points);
    points.forEach((p, i) => {
      if (got[i] === null) return;
      low = Math.min(low, got[i]);
      high = Math.max(high, got[i]);
      const miss = Math.abs(got[i] - want);
      if (!best || miss < best.miss) best = { p, miss };
    });
    if (!best || low === high) return { error: 'That plugin doesn\'t show me its numbers, so I can only turn it up or down.' };
    if (best.miss < 1e-6) break;
    const width = 1 / 32 ** (round + 1);
    points = grid.map((g) => Math.min(1, Math.max(0, best.p + (g * 2 - 1) * width)));
  }
  if (best.miss > Math.max(1, Math.abs(want) * 0.15)) return { error: `It only goes from ${Math.round(low * 10) / 10} to ${Math.round(high * 10) / 10}.` };
  return { value: best.p };
}
