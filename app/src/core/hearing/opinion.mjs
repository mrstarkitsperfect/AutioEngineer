// What an engineer would say about the numbers from measure.mjs, and what to do about it.
//   judge(m, 'vocal' | 'mix') -> [{ problem, say, move? }]   move: { type: 'eq', band, db, hz } or { type: 'volume', db }
// Only clear cases are called out: voices and songs differ, and a wrong "fix" is worse than none.

import { worst } from './measure.mjs';

const amount = (past, most) => -Math.min(most, Math.max(1.5, Math.round(past) / 2 + 1));
const khz = (hz) => (hz >= 1000 ? `${Math.round(hz / 100) / 10} kHz` : `${Math.round(hz / 10) * 10} Hz`);

export function judge(m, kind) {
  if (!m.heard) return [];
  const out = [];
  const { sub, low, lowmid, presence, sizzle } = m.bands;
  const eq = (problem, say, band, db, hz) => out.push({ problem, say: say(khz(hz)), move: { type: 'eq', band, db, hz } });
  if (m.over) out.push({ problem: 'CLIP', say: `it hits the ceiling ${m.over} time${m.over === 1 ? '' : 's'}, which can crackle`, move: { type: 'volume', db: -3 } });

  if (kind === 'vocal') {
    if (low > 11 && low > lowmid + 3) eq('BOOMY', (at) => `there's a boomy build-up near ${at}`, 'low', amount(low - 11, 5), worst(m, 80, 200));
    if (lowmid > 6.5) eq('MUDDY', (at) => `it's muddy near ${at}`, 'mid', amount(lowmid - 6.5, 5), worst(m, 200, 500));
    if (Math.max(low, lowmid) < -5) eq('THIN', (at) => `it's thin, so it could use some body near ${at}`, 'low', 2, 180);
    if (presence > -3.5) eq('HARSH', (at) => `it's harsh near ${at}`, 'high', amount(presence + 3.5, 4), worst(m, 2000, 5000));
    else if ((presence + sizzle) / 2 < -25) eq('DULL', (at) => `it's dull, so I'd add some clarity near ${at}`, 'high', 2.5, 5000);
    if (m.sizzlePeak > 3 && presence <= -3.5) eq('SIBILANT', (at) => `the S sounds jump out near ${at}. A de-esser is the cleaner fix, but this helps`, 'high', -2, worst(m, 5000, 9000));
    if (m.range > 15) out.push({ problem: 'UNEVEN', say: `the loud and soft words are ${Math.round(m.range)} dB apart, so a compressor would steady it (4:1, medium attack, 3 to 6 dB of reduction)` });
    if (m.noise > -30) out.push({ problem: 'NOISE', say: 'there\'s noise between the words: a fan, the room, or the beat leaking from your headphones' });
  } else {
    if (Math.max(sub, low) > 17) eq('BOOMY', (at) => `the low end takes over near ${at}`, 'low', amount(Math.max(sub, low) - 17, 4), sub > low ? 50 : worst(m, 80, 200));
    else if (Math.max(sub, low) < 1) eq('THIN', (at) => `the low end is light, so I'd add some near ${at}`, 'low', 2, 80);
    if (lowmid > 9) eq('MUDDY', (at) => `it's muddy near ${at}`, 'mid', amount(lowmid - 9, 3), worst(m, 200, 500));
    if (presence > -1) eq('HARSH', (at) => `it's harsh near ${at}`, 'high', amount(presence + 1, 3), worst(m, 2000, 5000));
    else if (sizzle < -22) eq('DULL', (at) => `the top is dull, so I'd open it up near ${at}`, 'high', 2, 9000);
    if (m.width > 1.1) out.push({ problem: 'PHASE', say: 'left and right fight each other, so parts can vanish on a phone speaker. Check any wideners' });
    else if (m.width < 0.01) out.push({ problem: 'NARROW', say: 'it\'s fully mono. Doubles and ad libs panned out would open it up' });
    if (Math.abs(m.lean) > 3) out.push({ problem: 'LEAN', say: `it leans ${m.lean > 0 ? 'right' : 'left'} by ${Math.abs(Math.round(m.lean))} dB` });
  }
  return out;
}

// The vocal against the whole song. vocal: loudness of the vocal, its fader included.
export function balance(vocalLufs, mixLufs) {
  const gap = Math.round((mixLufs - vocalLufs) * 10) / 10;
  if (gap > 9) return { problem: 'BURIED', say: `the vocal sits ${Math.round(gap)} dB under the song, which is low`, move: { type: 'volume', db: Math.min(4, Math.round(gap - 7)) } };
  if (gap < 0.5) return { problem: 'TOOLOUD', say: 'the vocal is louder than everything else put together', move: { type: 'volume', db: -2 } };
  return null;
}

export function levels(m, kind) {
  const loud = `about ${Math.round(m.lufs)} LUFS with peaks at ${m.peak} dB`;
  if (kind === 'vocal') return `It's ${loud}.`;
  if (m.lufs > -9) return `It's ${loud}, which is as loud as a finished master. If you haven't mastered yet, turn it down to leave room.`;
  if (m.peak > -1) return `It's ${loud}. Leave 3 to 6 dB of room before mastering.`;
  return `It's ${loud}. That leaves room to master; streaming services play songs back at about -14 LUFS.`;
}
