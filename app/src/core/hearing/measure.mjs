// Turns sound into the numbers an engineer cares about. Plain math, no model.
//   measure({ left, right, rate }) -> { heard, seconds, lufs, peak, over, range, noise, bands, width, ... }
// Levels are in dB. Band levels are compared with the 500 Hz to 2 kHz range, where a voice lives.

export const BANDS = { sub: [30, 60], low: [60, 200], lowmid: [200, 500], mid: [500, 2000], presence: [2000, 5000], sizzle: [5000, 9000], air: [9000, 16000] };
const SIZE = 4096;
const db = (power) => 10 * Math.log10(Math.max(power, 1e-12));
const round = (x) => Math.round(x * 10) / 10;

// In-place radix-2 FFT.
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k);
      const s = Math.sin(a * k);
      for (let i = k; i < n; i += len) {
        const j = i + len / 2;
        const xr = re[j] * c - im[j] * s;
        const xi = re[j] * s + im[j] * c;
        re[j] = re[i] - xr; im[j] = im[i] - xi;
        re[i] += xr; im[i] += xi;
      }
    }
  }
}

// The two loudness filters of ITU-R BS.1770, worked out for any sample rate.
function kWeight(x, rate) {
  const stage = (input, [b0, b1, b2, a1, a2]) => {
    const out = new Float32Array(input.length);
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    for (let i = 0; i < input.length; i++) {
      const y = b0 * input[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = input[i]; y2 = y1; y1 = y;
      out[i] = y;
    }
    return out;
  };
  let K = Math.tan((Math.PI * 1681.974450955533) / rate);
  let Q = 0.7071752369554196;
  const Vh = 10 ** (3.999843853973347 / 20);
  const Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q + K * K;
  const shelf = [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  K = Math.tan((Math.PI * 38.13547087602444) / rate);
  Q = 0.5003270373238773;
  a0 = 1 + K / Q + K * K;
  return stage(stage(x, shelf), [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]);
}

const percentile = (list, p) => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

export function measure({ left, right = left, rate }) {
  const n = left.length;
  // 100 ms steps, 400 ms windows, quiet parts left out: the standard way to measure loudness.
  const step = Math.round(rate / 10);
  const [kl, kr] = [kWeight(left, rate), kWeight(right, rate)];
  const power = [];
  for (let i = 0; i + step <= n; i += step) {
    let p = 0;
    for (let j = i; j < i + step; j++) p += kl[j] * kl[j] + kr[j] * kr[j];
    power.push(p / step);
  }
  const blocks = power.slice(3).map((_, i) => (power[i] + power[i + 1] + power[i + 2] + power[i + 3]) / 4);
  const mean = (list) => list.reduce((a, b) => a + b, 0) / (list.length || 1);
  const lk = (p) => db(p) - 0.691;
  const loudEnough = blocks.filter((p) => lk(p) > -70);
  const gate = lk(mean(loudEnough)) - 10;
  const kept = loudEnough.filter((p) => lk(p) > gate);
  let peak = 0;
  let over = 0; // places pinned at the ceiling
  let [run, ll, rr, lr] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const a = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    peak = Math.max(peak, a);
    run = a >= 0.9995 ? run + 1 : 0;
    if (run === 3) over += 1;
    ll += left[i] ** 2; rr += right[i] ** 2; lr += left[i] * right[i];
  }
  const heard = kept.length >= 5 && lk(mean(kept)) > -60;
  const base = { heard, seconds: round(n / rate), activeSeconds: round(power.filter((p) => lk(p) > Math.max(-60, gate)).length / 10), peak: round(db(peak * peak)), over };
  if (!heard) return base;

  // Spectrum of the parts where something is going on.
  const bins = new Float64Array(SIZE / 2);
  const window = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const hz = rate / SIZE;
  const between = (list, lo, hi) => {
    let p = 0;
    for (let k = Math.max(1, Math.ceil(lo / hz)); k < Math.min(list.length, hi / hz); k++) p += list[k];
    return p;
  };
  const sizzles = [];
  for (let i = 0; i + SIZE <= n; i += SIZE / 2) {
    const at = power[Math.min(power.length - 1, Math.floor((i + SIZE / 2) / step))];
    if (lk(at) < gate) continue;
    const re = new Float64Array(SIZE);
    const im = new Float64Array(SIZE);
    for (let j = 0; j < SIZE; j++) re[j] = ((left[i + j] + right[i + j]) / 2) * window[j];
    fft(re, im);
    const p = new Float64Array(SIZE / 2);
    for (let k = 0; k < SIZE / 2; k++) { p[k] = re[k] ** 2 + im[k] ** 2; bins[k] += p[k]; }
    sizzles.push(between(p, 5000, 9000));
  }
  const mid = between(bins, ...BANDS.mid) || 1e-12;
  const bands = Object.fromEntries(Object.entries(BANDS).map(([k, [lo, hi]]) => [k, round(db(between(bins, lo, hi) / mid))]));
  const midFrame = mid / (sizzles.length || 1);

  // Third-octave steps, to say where in a band the build-up is.
  const thirds = [];
  for (let c = 80; c < 12000; c *= 2 ** (1 / 3)) thirds.push({ hz: Math.round(c), db: db(between(bins, c / 1.122, c * 1.122) / mid) });

  const lively = kept.map(lk);
  const everything = power.map(lk);
  return {
    ...base,
    lufs: round(lk(mean(kept))),
    range: round(percentile(lively, 0.95) - percentile(lively, 0.1)), // loud phrases against soft ones
    noise: round(percentile(everything, 0.05) - lk(mean(kept))), // the quietest moments against the voice
    bands,
    sizzlePeak: round(db(percentile(sizzles, 0.95) / midFrame)),
    thirds,
    // 0 = the same in both ears, 1 = as different as can be
    width: Math.round((1 - lr / Math.sqrt(ll * rr || 1)) * 100) / 100,
    lean: round(db((rr || 1e-12) / (ll || 1e-12))),
  };
}

// The strongest spot between two frequencies.
export const worst = (m, lo, hi) => m.thirds.filter((t) => t.hz >= lo && t.hz <= hi).reduce((a, b) => (b.db > a.db ? b : a)).hz;
