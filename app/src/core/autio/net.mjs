// Runs the Autio model: a small transformer, in plain JavaScript. No GPU, no internet, no
// other packages. The weights (autio.bin) are trained by brain/train.py.
//
// It reads the artist's words and writes a short program such as VOL [3..4] UP SMALL,
// where [3..4] points at words in the sentence.

import { words, features } from './words.mjs';

const softmaxInPlace = (a) => {
  let max = -Infinity;
  for (const v of a) if (v > max) max = v;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += (a[i] = Math.exp(a[i] - max));
  for (let i = 0; i < a.length; i += 1) a[i] /= sum;
  return a;
};

const SMALL = new Set(['my', 'the', 'that', 'this']);

export class Net {
  // data: the bytes of autio.bin (Uint8Array or Node Buffer)
  constructor(data) {
    const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    const view = new DataView(buf);
    if (new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'AUT1') throw new Error('This is not an Autio model file.');
    const size = view.getUint32(4, true);
    this.cfg = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, size)));
    this.t = {};
    for (const [name, { shape, kind, at }] of Object.entries(this.cfg.tensors)) {
      const start = 8 + size + at;
      if (kind === 'f32') {
        this.t[name] = new Float32Array(buf, start, shape[0]);
      } else {
        const [rows, cols] = shape;
        const scale = new Float32Array(buf, start, rows);
        const small = new Int8Array(buf, start + rows * 4, rows * cols);
        const full = new Float32Array(rows * cols);
        for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) full[r * cols + c] = small[r * cols + c] * scale[r];
        this.t[name] = full;
      }
    }
    this.id = Object.fromEntries(this.cfg.vocab.map((w, i) => [w, i]));
  }

  linear(name, x) {
    const w = this.t[`${name}.weight`];
    const b = this.t[`${name}.bias`];
    const n = x.length;
    const y = new Float32Array(b.length);
    for (let r = 0; r < y.length; r += 1) {
      let s = b[r];
      const o = r * n;
      for (let c = 0; c < n; c += 1) s += w[o + c] * x[c];
      y[r] = s;
    }
    return y;
  }

  norm(name, x) {
    const w = this.t[`${name}.weight`];
    const b = this.t[`${name}.bias`];
    let mean = 0;
    for (const v of x) mean += v;
    mean /= x.length;
    let va = 0;
    for (const v of x) va += (v - mean) ** 2;
    const d = Math.sqrt(va / x.length + 1e-5);
    return x.map((v, i) => ((v - mean) / d) * w[i] + b[i]);
  }

  // One query against many keys; every head looks at its own slice.
  attend(q, keys, values) {
    const { dim, heads } = this.cfg;
    const hd = dim / heads;
    const out = new Float32Array(dim);
    for (let h = 0; h < heads; h += 1) {
      const lo = h * hd;
      const a = new Float32Array(keys.length);
      for (let i = 0; i < keys.length; i += 1) {
        let s = 0;
        for (let j = lo; j < lo + hd; j += 1) s += q[j] * keys[i][j];
        a[i] = s / Math.sqrt(hd);
      }
      softmaxInPlace(a);
      for (let i = 0; i < keys.length; i += 1) for (let j = lo; j < lo + hd; j += 1) out[j] += a[i] * values[i][j];
    }
    return out;
  }

  feed(p, x) {
    const y = this.linear(`${p}.b`, this.linear(`${p}.a`, this.norm(`${p}.n2`, x)).map((v) => (v > 0 ? v : 0)));
    return x.map((v, i) => v + y[i]);
  }

  encode(list, flags) {
    const { dim, enc, buckets, grams } = this.cfg;
    const { 'grams.weight': g, 'flag.weight': f, 'pos.weight': pos } = this.t;
    let xs = list.map((w, i) => {
      const ids = features(w, buckets, grams);
      const x = new Float32Array(dim);
      const n = Math.sqrt(ids.length);
      for (let d = 0; d < dim; d += 1) {
        let s = 0;
        for (const id of ids) s += g[id * dim + d];
        x[d] = s / n + f[flags[i] * dim + d] + pos[i * dim + d];
      }
      return x;
    });
    for (let b = 0; b < enc; b += 1) {
      const p = `enc.${b}`;
      const qkv = xs.map((x) => this.linear(`${p}.qkv`, this.norm(`${p}.n1`, x)));
      const k = qkv.map((v) => v.subarray(dim, 2 * dim));
      const v = qkv.map((z) => z.subarray(2 * dim));
      xs = xs.map((x, i) => {
        const y = this.linear(`${p}.o`, this.attend(qkv[i], k, v));
        return this.feed(p, x.map((a, d) => a + y[d]));
      });
    }
    return xs.map((x) => this.norm('en', x));
  }

  // -> { program: ['VOL', { start, end }, 'UP', ...], sure: 0..1 }, or null for empty text.
  // start and end are positions in the text. known: a Set of words that name mixer tracks.
  read(text, known = new Set()) {
    const { dim, dec, maxsrc, maxout, vocab } = this.cfg;
    const V = vocab.length;
    const src = words(text, maxsrc);
    if (!src.length) return null;
    const mem = this.encode(src.map((w) => w.word), src.map((w) => (known.has(w.word) ? 1 : 0)));
    const cross = Array.from({ length: dec }, (_, b) => {
      const kv = mem.map((m) => this.linear(`dec.${b}.ckv`, m));
      return { k: kv.map((z) => z.subarray(0, dim)), v: kv.map((z) => z.subarray(dim)), ks: [], vs: [] };
    });
    const pk = mem.map((m) => this.linear('pk', m));
    const out = [this.id.BOS];
    let sure = 1;
    for (let step = 0; step < maxout - 1; step += 1) {
      const last = out[step];
      let x = last >= V ? this.linear('cp', mem[last - V]) : this.t['tok.weight'].slice(last * dim, (last + 1) * dim);
      x = x.map((v, d) => v + this.t['opos.weight'][step * dim + d]);
      for (let b = 0; b < dec; b += 1) {
        const p = `dec.${b}`;
        const c = cross[b];
        const qkv = this.linear(`${p}.qkv`, this.norm(`${p}.n1`, x));
        c.ks.push(qkv.subarray(dim, 2 * dim));
        c.vs.push(qkv.subarray(2 * dim));
        const y = this.linear(`${p}.o`, this.attend(qkv, c.ks, c.vs));
        x = x.map((v, d) => v + y[d]);
        const z = this.linear(`${p}.co`, this.attend(this.linear(`${p}.cq`, this.norm(`${p}.n3`, x)), c.k, c.v));
        x = this.feed(p, x.map((v, d) => v + z[d]));
      }
      x = this.norm('dn', x);
      // After PTR come two pointers (first and last word); everywhere else, a meaning word.
      const first = last === this.id.PTR;
      const second = out[step - 1] === this.id.PTR;
      let scores;
      if (first || second) {
        const q = this.linear('pq', x);
        scores = Float32Array.from(pk, (k, i) => (second && i < last - V ? -1e9 : k.reduce((s, v, d) => s + v * q[d], 0) / Math.sqrt(dim)));
      } else {
        scores = this.linear('head', x);
      }
      softmaxInPlace(scores);
      let best = 0;
      for (let i = 1; i < scores.length; i += 1) if (scores[i] > scores[best]) best = i;
      // "my vocal" or just "vocal": the same track, so doubt between those two is no doubt.
      const same = first ? [best - 1, best + 1].filter((i) => scores[i] > 0 && SMALL.has(src[Math.min(i, best)].word)).reduce((s, i) => s + scores[i], 0) : 0;
      sure = Math.min(sure, scores[best] + same);
      if (!first && !second && best === this.id.EOS) break;
      out.push(first || second ? V + best : best);
    }
    const program = [];
    for (let i = 1; i < out.length; i += 1) {
      if (out[i] === this.id.PTR) {
        if (i + 2 < out.length) program.push({ start: src[out[i + 1] - V].start, end: src[out[i + 2] - V].end });
        i += 2;
      } else {
        program.push(vocab[out[i]]);
      }
    }
    return { program, sure };
  }
}
