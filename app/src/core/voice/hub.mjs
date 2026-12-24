// The main-process side of listening: owns the worker, and picks between the two ways of
// hearing the microphone. The Bridge on the vocal insert gets it from FL itself, so it works
// whatever audio driver FL uses; the Windows microphone is there when no Bridge is.

import { Worker } from 'node:worker_threads';
import { RATE } from './sound.mjs';

const HEARD_LATELY = 10000;

export class VoiceHub {
  constructor({ model, bridges, onEvent, makeWorker }) {
    Object.assign(this, { model, bridges, onEvent });
    this.makeWorker = makeWorker || (() => new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { model } }));
    this.worker = null;
    this.asked = new Set(); // Bridges asked to send sound
    this.bridgeAt = 0;
    this.from = '';
    this.playing = false;
    this.lessonDone = null;
  }

  async start({ taught = null } = {}) {
    if (this.worker) return { ok: true };
    const worker = this.makeWorker();
    this.worker = worker;
    const ready = await new Promise((resolve) => {
      worker.on('message', (m) => {
        if (m.t === 'ready' || m.t === 'failed') resolve(m);
        else if (m.t === 'lesson') this.lessonDone?.(m);
        else this.onEvent(m);
      });
      worker.on('error', (err) => {
        resolve({ t: 'failed', error: err.message });
        if (this.worker === worker) {
          this.stop();
          this.onEvent({ t: 'failed', error: err.message });
        }
      });
    });
    if (ready.t === 'failed') {
      this.stop();
      return { ok: false, error: `Listening couldn't start: ${ready.error}` };
    }
    if (this.worker !== worker) return { ok: false, error: 'Stopped.' };
    worker.postMessage({ t: 'taught', taught });
    this.askBridges();
    return { ok: true };
  }

  stop() {
    this.worker?.terminate();
    this.worker = null;
    for (const id of this.asked) this.bridges.request(id, { t: 'listen', point: 'in', on: false });
    this.asked.clear();
    this.from = '';
    this.bridgeAt = 0;
  }

  // Call when Bridges come and go.
  askBridges() {
    if (!this.worker) return;
    const list = this.bridges.list();
    const vocal = this.bridges.constructor.pickVocal(list.filter((b) => b.hears));
    for (const id of [...this.asked]) {
      if (id === vocal?.id) continue;
      this.asked.delete(id);
      if (list.some((b) => b.id === id)) this.bridges.request(id, { t: 'listen', point: 'in', on: false });
    }
    if (vocal && !this.asked.has(vocal.id)) {
      this.asked.add(vocal.id);
      this.bridges.request(vocal.id, { t: 'listen', point: 'in', on: true, rate: RATE });
    }
  }

  bridgeSound({ id, point, rate, pcm }) {
    if (point !== 'in' || rate !== RATE || !this.asked.has(id)) return;
    let peak = 0;
    for (const v of pcm) peak = Math.max(peak, Math.abs(v));
    // Sound on the insert while FL is stopped can only be the live microphone. While it plays,
    // it could be old takes, so that alone doesn't prove the mic comes through here.
    if (peak > 3e-4 && !this.playing) this.bridgeAt = Date.now();
    if (this.fromBridge()) this.pass(pcm, 'fl');
  }

  micSound(audio) {
    if (!this.fromBridge()) this.pass(audio, 'windows');
  }

  fromBridge() { return Date.now() - this.bridgeAt < HEARD_LATELY || (this.playing && this.from === 'fl'); }

  pass(audio, from) {
    if (!this.worker) return;
    if (from !== this.from) {
      this.from = from;
      this.worker.postMessage({ t: 'reset' });
      this.onEvent({ t: 'source', from });
    }
    this.worker.postMessage({ t: 'sound', audio });
  }

  setState(state) {
    this.playing = Boolean(state.playing);
    this.worker?.postMessage({ t: 'state', state });
  }

  lesson({ kind, on }) {
    if (!this.worker) return null;
    if (on) {
      this.worker.postMessage({ t: 'lesson', kind, on: true });
      return null;
    }
    return new Promise((resolve) => {
      this.lessonDone = resolve;
      this.worker.postMessage({ t: 'lesson', on: false });
    });
  }

  setTaught(taught) { this.worker?.postMessage({ t: 'taught', taught }); }
}
