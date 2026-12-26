// Autio's beat maker. Starts from a style's groove, bends it to a mood, and varies it, so
// two asks never give the same pattern. The one of the bar and the backbeat stay put.

import { makeBeat } from '../beats.mjs';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Small seeded random numbers, so a beat can be made again exactly (and tested).
export function dice(seed) {
  let s = (Math.floor(seed * 4294967296) || 1) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rowOf = (p, role) => p.rows.find((r) => r.role === role);
const sort = (row) => row.hits.sort((a, b) => a.step - b.step);
const has = (row, step) => row.hits.some((h) => h.step === step);

function put(p, role, step, velocity, note = null) {
  let row = rowOf(p, role);
  if (!row) p.rows.push(row = { role, hits: [] });
  if (!has(row, step)) row.hits.push({ step, velocity, note });
  sort(row);
}

const drop = (p, role) => { p.rows = p.rows.filter((r) => r.role !== role); };
const thin = (row, keep) => { if (row) row.hits = row.hits.filter(keep); };
const loud = (p, role, by) => p.rows.filter((r) => !role || r.role === role).forEach((r) => r.hits.forEach((h) => { h.velocity = clamp(Math.round(h.velocity * by), 30, 127); }));
const snareRole = (p) => (rowOf(p, 'snare') ? 'snare' : 'clap');
const bassRoot = (p) => rowOf(p, 'bass')?.hits[0]?.note ?? 60;

function melody(p, steps) {
  const row = rowOf(p, 'bass');
  const root = bassRoot(p);
  row?.hits.forEach((h, i) => { h.note = root + steps[i % steps.length]; });
}

// A kick and the bass under it, on a free step.
function kickAt(p, step, velocity = 96) {
  put(p, 'kick', step, velocity);
  if (rowOf(p, 'bass')) put(p, 'bass', step, velocity, bassRoot(p));
}

const free = (p, role, steps, roll) => {
  const open = steps.filter((s) => !rowOf(p, role) || !has(rowOf(p, role), s));
  return open.length ? open[Math.floor(roll() * open.length)] : null;
};

const MOODS = {
  DARK(p) { melody(p, [0, 0, 1, -4]); loud(p, 'hat', 0.85); drop(p, 'openhat'); },
  HARD(p, roll) { loud(p, null, 1.12); const s = free(p, 'kick', [3, 7, 11, 14], roll); if (s !== null) kickAt(p, s, 112); },
  CHILL(p, roll) { loud(p, null, 0.8); thin(rowOf(p, 'hat'), (h) => h.step % 4 === 0 || roll() > 0.4); },
  BOUNCY(p, roll) { const s = free(p, 'kick', [3, 6, 11, 14], roll); if (s !== null) kickAt(p, s, 100); put(p, 'perc', 3, 78); put(p, 'perc', 11, 74); },
  SAD(p) { melody(p, [0, -2, -4, -5]); thin(rowOf(p, 'kick'), (h) => h.step % 2 === 0 || h.velocity > 110); loud(p, null, 0.88); },
  HYPE(p) { for (let s = 0; s < 16; s += 2) put(p, 'hat', s, s % 4 ? 88 : 104); for (const s of [2, 10]) put(p, 'openhat', s, 84); put(p, 'clap', 12, 112); loud(p, null, 1.06); },
  SIMPLE(p) { drop(p, 'perc'); drop(p, 'openhat'); thin(rowOf(p, 'hat'), (h) => h.step % 4 === 0); for (const r of ['kick', 'bass']) thin(rowOf(p, r), (h, i) => i === 0 || h.step % 4 === 2 || h.step % 8 === 0); },
  BUSY(p, roll) { for (let s = 0; s < 16; s += 1) if (s % 2 === 0 || roll() > 0.5) put(p, 'hat', s, s % 4 ? 72 : 98); put(p, snareRole(p), roll() > 0.5 ? 15 : 7, 58); const s = free(p, 'kick', [5, 7, 11, 13], roll); if (s !== null) kickAt(p, s); },
};

// Nudge a groove without losing it: one weak kick moves, a few hats and velocities change.
function vary(p, roll) {
  const kick = rowOf(p, 'kick');
  const bass = rowOf(p, 'bass');
  const weak = kick?.hits.filter((h) => h.step % 4 !== 0) || [];
  if (weak.length && roll() > 0.35) {
    const h = weak[Math.floor(roll() * weak.length)];
    const to = clamp(h.step + (roll() > 0.5 ? 1 : -1), 1, 15);
    if (!has(kick, to)) {
      const under = bass?.hits.find((b) => b.step === h.step);
      if (under && !has(bass, to)) under.step = to;
      h.step = to;
      if (bass) sort(bass);
      sort(kick);
    }
  }
  const hat = rowOf(p, 'hat');
  if (hat) {
    const s = 1 + 2 * Math.floor(roll() * 8);
    if (roll() > 0.45) put(p, 'hat', s, 66);
    hat.hits.forEach((h) => { h.velocity = clamp(Math.round(h.velocity + (roll() - 0.5) * 16), 40, 127); });
  }
  if (bass && roll() > 0.6) bass.hits[bass.hits.length - 1].note = bassRoot(p) + [3, -2, 5, -5][Math.floor(roll() * 4)];
}

function intro(verse) {
  const p = structuredClone(verse);
  p.name = 'Intro';
  drop(p, 'kick');
  drop(p, 'perc');
  thin(rowOf(p, 'bass'), (_h, i) => i === 0);
  loud(p, null, 0.8);
  return p;
}

const tidy = (beat) => {
  beat.patterns.forEach((p) => { p.rows = p.rows.filter((r) => r.hits.length); });
  return beat;
};

export function compose({ style = 'trap', moods = [], key = '', bpm = null, seed = Math.random() }) {
  const roll = dice(seed);
  const beat = makeBeat(style, { key });
  beat.key = key;
  if (bpm) beat.bpm = bpm;
  else if (moods.includes('CHILL') || moods.includes('SAD')) beat.bpm = Math.round(beat.bpm * 0.93);
  for (const p of beat.patterns) {
    vary(p, roll);
    for (const m of moods) MOODS[m]?.(p, roll);
  }
  beat.patterns.push(intro(beat.patterns[1]));
  const word = moods.length ? `${moods[0][0]}${moods[0].slice(1).toLowerCase()} ` : '';
  beat.name = `${word}${beat.name}`;
  return tidy(beat);
}

const PART = { HATS: ['hat'], KICK: ['kick'], SNARE: ['snare', 'clap'], BASS: ['bass'], PERC: ['perc'], ALL: null };

// A changed copy of a beat: part is HATS, KICK, SNARE, BASS, PERC or ALL.
export function tweak(old, part, how, seed = Math.random()) {
  const roll = dice(seed);
  const beat = structuredClone(old);
  const n = Number(old.name.match(/ v(\d+)$/)?.[1] || 1) + 1;
  beat.name = `${old.name.replace(/ v\d+$/, '')} v${n}`.slice(0, 24);
  for (const p of beat.patterns) {
    if (!PART[part]) {
      if (how === 'NEW') { vary(p, roll); vary(p, roll); const s = free(p, 'kick', [3, 6, 7, 10, 11, 14], roll); if (s !== null) kickAt(p, s); } else MOODS[how]?.(p, roll);
      continue;
    }
    const roles = PART[part].filter((r) => rowOf(p, r));
    const role = roles[0] || (p.name === 'Intro' ? null : PART[part][0]);
    if (!role) continue;
    const spots = { HATS: [1, 3, 5, 7, 9, 11, 13, 15], KICK: [3, 6, 7, 10, 11, 14], SNARE: [7, 10, 15], BASS: [3, 6, 11, 14], PERC: [3, 6, 11, 14] }[part];
    const add = (count, v) => { for (let i = 0; i < count; i += 1) { const s = free(p, role, spots, roll); if (s !== null) put(p, role, s, v, role === 'bass' ? bassRoot(p) + [0, 3, -2][Math.floor(roll() * 3)] : null); } };
    const row = () => rowOf(p, role);
    if (how === 'MORE') add(part === 'HATS' ? 4 : 2, part === 'HATS' ? 70 : 92);
    if (how === 'LESS') { const strong = part === 'HATS' ? 4 : 8; thin(row(), (h, i) => i === 0 || h.step % strong === 0 || (h.velocity > 100 && roll() > 0.4)); }
    if (how === 'LOUDER') roles.forEach((r) => loud(p, r, 1.2));
    if (how === 'SOFTER') roles.forEach((r) => loud(p, r, 0.75));
    if (how === 'DROP') roles.forEach((r) => drop(p, r));
    if (how === 'BOUNCY') { thin(row(), (h) => h.step % 8 === 0 || h.step % 2 === 1 || h.velocity > 100); add(2, 96); }
    if (how === 'NEW') { thin(row(), (h, i) => i === 0 || h.step % 8 === 0 || h.velocity > 110); add(part === 'HATS' ? 5 : part === 'SNARE' ? 1 : 3, part === 'HATS' ? 78 : 94); }
  }
  return tidy(beat);
}

