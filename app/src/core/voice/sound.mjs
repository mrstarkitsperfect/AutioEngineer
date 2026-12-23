// Is this talking, rapping or singing? Judged from the sound itself, before any words.
//
// Singing holds notes: long voiced stretches where the pitch sits still. Rapping has the
// moving pitch of talking, but keeps going with the beat. Until the artist has shown us their
// own voice (Teach), simple rules decide; after that, their examples do.

export const RATE = 16000;
const HOP = 160; // 10 ms
const KINDS = ['talking', 'rapping', 'singing'];

// Pitch in semitones (or null when unvoiced) and loudness, every 10 ms.
export function track(audio) {
  // Half rate is plenty for pitch and much quicker. The two-point average keeps hiss from folding down.
  const x = new Float32Array(audio.length >> 1);
  for (let i = 0; i < x.length; i++) x[i] = (audio[2 * i] + audio[2 * i + 1]) / 2;
  const [hop, win, low, high] = [HOP / 2, 256, 16, 114]; // 70 to 500 Hz
  const frames = Math.max(0, Math.floor((x.length - win - high) / hop));
  const pitch = new Array(frames).fill(null);
  const level = new Float32Array(frames);
  let loudest = 0;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = 0; i < win; i++) e += x[f * hop + i] ** 2;
    level[f] = Math.sqrt(e / win);
    loudest = Math.max(loudest, level[f]);
  }
  for (let f = 0; f < frames; f++) {
    if (level[f] < loudest * 0.06 || level[f] < 1e-4) continue;
    const at = f * hop;
    const scores = new Float32Array(high + 2);
    let best = 0;
    for (let lag = low; lag <= high; lag++) {
      let dot = 0;
      let a = 1e-9;
      let b = 1e-9;
      for (let i = 0; i < win; i++) {
        const p = x[at + i];
        const q = x[at + i + lag];
        dot += p * q;
        a += p * p;
        b += q * q;
      }
      scores[lag] = dot / Math.sqrt(a * b);
      if (scores[lag] > best) best = scores[lag];
    }
    if (best < 0.6) continue;
    // The first strong peak, not the tallest: the tallest is often an octave down.
    for (let lag = low + 1; lag < high; lag++) {
      if (scores[lag] > best * 0.88 && scores[lag] >= scores[lag - 1] && scores[lag] >= scores[lag + 1]) {
        const [l, m, r] = [scores[lag - 1], scores[lag], scores[lag + 1]];
        const shift = (l - r) / (2 * (l - 2 * m + r) || 1);
        pitch[f] = 12 * Math.log2(8000 / (lag + shift));
        break;
      }
    }
  }
  return { pitch, level };
}

// What the ear can use, as plain numbers.
export function features(audio, { tempo = 0 } = {}) {
  const { pitch, level } = track(audio);
  const n = pitch.length || 1;
  const voiced = pitch.filter((p) => p !== null).length;

  // How much of the voiced time is spent on held notes of 200 ms or more.
  let held = 0;
  let runs = 0;
  let from = 0;
  let sum = 0;
  let count = 0;
  const close = (end) => {
    if (end - from >= 20) held += end - from;
    from = end;
    sum = 0;
    count = 0;
  };
  for (let f = 0; f < n; f++) {
    const p = pitch[f];
    if (p === null || p === undefined) { close(f); from = f + 1; continue; }
    if (f && pitch[f - 1] === null) runs += 1;
    if (count && Math.abs(p - sum / count) > 0.7) close(f);
    sum += p;
    count += 1;
  }
  close(n);

  // Syllables: places where the loudness jumps.
  const smooth = level.map((_, f) => (level[Math.max(0, f - 1)] + level[f] + level[Math.min(n - 1, f + 1)]) / 3);
  const peak = Math.max(1e-6, ...smooth);
  const onsets = [];
  for (let f = 4; f < n - 1; f++) {
    const rise = (smooth[f] - smooth[f - 4]) / peak;
    if (rise > 0.13 && rise >= (smooth[f + 1] - smooth[f - 3]) / peak && (!onsets.length || f - onsets[onsets.length - 1] > 8)) onsets.push(f);
  }
  const seconds = n / 100;
  const quiet = smooth.filter((v) => v < peak * 0.08).length / n;

  // How well the syllables sit on a sixteenth-note grid, wherever that grid starts.
  let grid = 0;
  if (tempo > 0 && onsets.length > 4) {
    const step = 1500 / tempo; // a sixteenth, in 10 ms frames
    let c = 0;
    let s = 0;
    for (const f of onsets) { c += Math.cos((2 * Math.PI * f) / step); s += Math.sin((2 * Math.PI * f) / step); }
    grid = Math.hypot(c, s) / onsets.length;
  }
  return { seconds, voiced: voiced / n, held: held / (voiced || 1), run: voiced / Math.max(1, runs) / 100, rate: onsets.length / seconds, quiet, grid };
}

const VECTOR = ['voiced', 'held', 'run', 'rate', 'quiet', 'grid'];
const SPREAD = { voiced: 0.12, held: 0.12, run: 0.15, rate: 1.2, quiet: 0.1, grid: 0.2 };

// playing: is FL's transport running? taught: Teach.saved().
export function kindOf(f, { playing = false, taught = null } = {}) {
  if (f.seconds < 0.25) return { kind: 'talking', sure: 0.3 };
  const byRule = rule(f, playing);
  if (!taught || !KINDS.every((k) => taught[k]?.length >= 3)) return byRule;
  // Their own examples: which kind is this most like, allowing for how much each one varies?
  const score = KINDS.map((k) => {
    const rows = taught[k];
    let s = 0;
    for (const key of VECTOR) {
      if (key === 'grid' && !playing) continue;
      const mean = rows.reduce((a, r) => a + r[key], 0) / rows.length;
      const vary = Math.sqrt(rows.reduce((a, r) => a + (r[key] - mean) ** 2, 0) / rows.length + SPREAD[key] ** 2);
      s -= Math.min(9, ((f[key] - mean) / vary) ** 2) / 2 + Math.log(vary);
    }
    // Nobody raps or sings a take over silence as often as they talk between takes.
    return s + (playing ? (k === 'talking' ? -0.7 : 0) : (k === 'talking' ? 1 : 0));
  });
  const top = Math.max(...score);
  const total = score.reduce((a, s) => a + Math.exp(s - top), 0);
  return { kind: KINDS[score.indexOf(top)], sure: 1 / total };
}

function rule(f, playing) {
  if (f.held > 0.45 && f.voiced > 0.35 && f.run > 0.16) return { kind: 'singing', sure: Math.min(0.95, 0.4 + f.held) };
  if (playing && f.seconds > 2 && f.quiet < 0.45 && (f.grid > 0.4 || (f.rate > 3 && f.seconds > 4))) return { kind: 'rapping', sure: 0.7 };
  return { kind: 'talking', sure: playing && f.seconds > 2 ? 0.55 : 0.75 };
}

// "Show me your voice": a few seconds each of talking, rapping and singing, kept as numbers
// only. The recordings themselves are thrown away.
export function lesson(audio, opts) {
  const size = 3 * RATE;
  const rows = [];
  for (let at = 0; at + size <= audio.length; at += size / 2) {
    const f = features(audio.subarray(at, at + size), opts);
    if (f.voiced > 0.12) rows.push(Object.fromEntries(VECTOR.map((k) => [k, Math.round(f[k] * 1000) / 1000])));
  }
  return rows;
}
