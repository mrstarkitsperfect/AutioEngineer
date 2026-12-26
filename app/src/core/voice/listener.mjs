// Cuts the microphone into things that were said, works out what kind of sound each one is,
// and writes down the ones that could be for Autio. Recordings are never kept.

import { RATE, features, kindOf, lesson } from './sound.mjs';

const FRAME = 320; // 20 ms
const BEFORE = 15; // frames kept from before the voice came in
const HUSH = 35; // frames of quiet that end a sentence (0.7 s)
const LONGEST = 12 * RATE; // nobody asks for something for 12 seconds straight
const LONGEST_IN_TAKE = 3 * RATE; // while recording, only a short "Autio, stop" is worth the work

export class Listener {
  // hear: async (Float32Array) => text. onEvent gets:
  //   { t: 'kind', kind }                       while someone is still going
  //   { t: 'said', kind, sure, raw, seconds }   when they stop (raw is null when not written down)
  constructor({ hear, onEvent }) {
    this.hear = hear;
    this.onEvent = onEvent;
    this.state = { playing: false, recording: false, tempo: 0 };
    this.taught = null;
    this.floor = 0.002;
    this.rest = new Float32Array(0);
    this.before = [];
    this.clip = null;
    this.queue = Promise.resolve();
    this.waiting = 0;
    this.teaching = null;
  }

  setState(state) { Object.assign(this.state, state); }

  feed(chunk) {
    if (this.teaching) {
      this.teaching.parts.push(chunk);
      return;
    }
    const all = new Float32Array(this.rest.length + chunk.length);
    all.set(this.rest);
    all.set(chunk, this.rest.length);
    let at = 0;
    for (; at + FRAME <= all.length; at += FRAME) this.frame(all.slice(at, at + FRAME));
    this.rest = all.slice(at);
  }

  frame(f) {
    let e = 0;
    for (const v of f) e += v * v;
    const level = Math.sqrt(e / FRAME);
    // The room's own noise: falls quickly to a quieter room, creeps up slowly.
    if (!this.clip) this.floor = level < this.floor ? this.floor * 0.9 + level * 0.1 : Math.min(0.02, this.floor * 1.004 + 1e-7);
    const loud = level > Math.max(0.004, this.floor * 3.2);
    if (!this.clip) {
      this.before.push({ f, loud });
      if (this.before.length > BEFORE) this.before.shift();
      if (this.before.slice(-5).filter((b) => b.loud).length < 4) return;
      this.clip = { parts: this.before.map((b) => b.f), quiet: 0, during: { ...this.state }, checked: 0 };
      this.before = [];
      return;
    }
    const c = this.clip;
    c.parts.push(f);
    c.quiet = level > Math.max(0.003, this.floor * 2.2) ? 0 : c.quiet + 1;
    c.during.recording ||= this.state.recording;
    c.during.playing ||= this.state.playing;
    const size = c.parts.length * FRAME;
    if (size - c.checked >= 1.5 * RATE) {
      c.checked = size;
      this.onEvent({ t: 'kind', ...this.kind(join(c.parts.slice(-300)), c.during) }); // the last 6 s
    }
    if (c.quiet >= HUSH || size >= LONGEST) this.finish(size >= LONGEST);
  }

  kind(audio, during) {
    return kindOf(features(audio, { tempo: this.state.tempo }), { playing: during.playing, taught: this.taught });
  }

  finish(cutOff) {
    const c = this.clip;
    this.clip = null;
    const audio = join(c.parts.slice(0, c.parts.length - Math.max(0, c.quiet - 10)));
    const seconds = audio.length / RATE;
    if (seconds < 0.35) return;
    const k = this.kind(audio, c.during);
    const event = { t: 'said', ...k, seconds, during: c.during, raw: null };
    // Writing words down costs processor time, so skip what can't be a request.
    const worth = !cutOff && !(k.kind === 'singing' && k.sure > 0.8 && seconds > 2.5) && audio.length <= (c.during.recording ? LONGEST_IN_TAKE : LONGEST) && this.waiting < 2;
    if (!worth) {
      this.onEvent(event);
      return;
    }
    this.waiting += 1;
    this.queue = this.queue.then(async () => {
      try {
        event.raw = await this.hear(even(audio));
      } catch (err) {
        event.error = err.message;
      }
      this.waiting -= 1;
      this.onEvent(event);
    });
  }

  // Collect one kind of voice, then keep only the measurements.
  startLesson(kind) {
    this.clip = null;
    this.teaching = { kind, parts: [] };
  }

  endLesson() {
    if (!this.teaching) return null;
    const { kind, parts } = this.teaching;
    this.teaching = null;
    return { kind, rows: lesson(join(parts), { tempo: this.state.tempo }) };
  }

  reset() {
    this.clip = null;
    this.before = [];
    this.teaching = null;
    this.rest = new Float32Array(0);
  }
}

function join(parts) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// Quiet mics are written down better at a normal level.
function even(audio) {
  let peak = 1e-6;
  for (const v of audio) peak = Math.max(peak, Math.abs(v));
  const gain = Math.min(12, 0.7 / peak);
  return audio.map((v) => v * gain);
}
