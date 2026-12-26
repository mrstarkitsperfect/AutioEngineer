// Collects a few seconds of what a Bridge hears after its plugins, and measures it.
// The sound itself is thrown away right after.

import { measure } from './measure.mjs';

export class Ears {
  constructor(bridges) {
    this.bridges = bridges;
    this.open = new Map(); // bridge id -> { rate, parts, frames, voiced }
  }

  // Hand every sound message from the Bridges here.
  sound({ id, point, rate, channels, pcm }) {
    const take = this.open.get(id);
    if (!take || point !== 'out') return;
    if (take.rate !== rate) Object.assign(take, { rate, parts: [], frames: 0, voiced: 0 });
    let peak = 0;
    for (const v of pcm) peak = Math.max(peak, Math.abs(v));
    if (!take.voiced && peak < 0.003) return; // still quiet: keep waiting
    take.parts.push({ pcm, channels });
    take.frames += pcm.length / channels;
    if (peak >= 0.003) take.voiced += pcm.length / channels;
  }

  // ids: which Bridges. Waits until each has `seconds` of sound, or gives up after `patience`.
  //   -> { ok, heard: { [id]: measurements } }
  async listen({ ids, seconds = 8, patience = 20 }) {
    if (this.open.size) return { ok: false, error: 'I\'m already listening.' };
    for (const id of ids) this.open.set(id, { rate: 0, parts: [], frames: 0, voiced: 0 });
    try {
      const asked = await Promise.all(ids.map((id) => this.bridges.request(id, { t: 'listen', point: 'out', on: true })));
      const bad = asked.find((r) => !r.ok);
      if (bad) return { ok: false, error: /unknown order/i.test(bad.error) ? 'Your Bridge plugin is an older version that can\'t hear. Install it again from the Plugins tab, then restart FL.' : bad.error };
      const end = Date.now() + patience * 1000;
      const enough = () => [...this.open.values()].every((t) => t.rate && t.voiced >= seconds * t.rate);
      while (Date.now() < end && !enough()) await new Promise((r) => setTimeout(r, 100));
      return { ok: true, heard: Object.fromEntries([...this.open].map(([id, t]) => [id, finish(t)])) };
    } finally {
      for (const id of ids) this.bridges.request(id, { t: 'listen', point: 'out', on: false });
      this.open.clear();
    }
  }
}

function finish({ rate, parts, frames }) {
  if (!rate || frames < rate) return { heard: false };
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  let at = 0;
  for (const { pcm, channels } of parts) {
    for (let i = 0; i + channels <= pcm.length; i += channels, at++) {
      left[at] = pcm[i];
      right[at] = pcm[i + channels - 1];
    }
  }
  return measure({ left, right, rate });
}
