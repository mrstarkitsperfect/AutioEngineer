// A pretend FL Studio, so the overlay can be tried (and tested) without FL.
// It behaves like device_AutioEngineer.py on top of a fake transport.

import { Emitter } from './emitter.mjs';
import { flSupport } from '../core/versions.mjs';

export class SimulatorAdapter extends Emitter {
  constructor({ timers = globalThis, tempo = 140, ppq = 96 } = {}) {
    super();
    this.timers = timers;
    this.fl = { playing: false, recording: false, pos: 0, tempo, ppq, armed: [{ index: 1, name: 'Lead Vox' }] };
    this.job = null;
    this.recorded = [];
    this.connected = false;
  }

  capabilities() {
    return { name: 'FL Studio (simulator)', armDetect: true, record: true, punch: true, markers: true, createTracks: false, loadPlugins: false };
  }

  listPorts() {
    return { inputs: ['Simulator'], outputs: ['Simulator'] };
  }

  portStatus() {
    return { toFl: true, fromFl: true };
  }

  start() {
    this.timer = this.timers.setInterval(() => this.tick(50), 50);
    this.timers.setTimeout(() => {
      this.connected = true;
      this.emit('connected', { script: 'sim', api: 36, major: 26, minor: 1, version: 'Simulator (acts like FL Studio 2026)', ppq: this.fl.ppq, support: flSupport(26) });
      this.pushState();
    }, 300);
  }

  stopAdapter() {
    if (this.timer) this.timers.clearInterval(this.timer);
  }

  // --- things the artist would do in FL ---
  toggleArm() {
    this.fl.armed = this.fl.armed.length ? [] : [{ index: 1, name: 'Lead Vox' }];
    this.pushState();
  }

  pressStop() {
    this.fl.playing = false;
    this.pushState();
  }

  // --- commands from the app ---
  send(type, f = {}) {
    const n = (k) => Number(f[k]) || 0;
    if (type === 'hello') this.pushState();
    if (type === 'stop') {
      this.job = null;
      this.fl.playing = false;
      this.fl.recording = false;
    }
    if (type === 'take') {
      this.fl.pos = n('start');
      this.fl.recording = true;
      this.fl.playing = true;
      this.job = { id: f.id, kind: 'take', phase: 'rec', start: n('start'), end: n('end'), from: n('start') };
    }
    if (type === 'punch') {
      const from = Math.max(0, n('start') - n('preroll'));
      this.fl.pos = from;
      this.fl.playing = true;
      const now = f.method === 'preroll' || from >= n('start');
      this.fl.recording = now;
      this.job = { id: f.id, kind: 'punch', phase: now ? 'rec' : 'preroll', start: n('start'), end: n('end'), from };
    }
    this.pushState();
    return true;
  }

  tick(ms) {
    if (!this.fl.playing) {
      if (this.job) this.finish('stopped');
      return;
    }
    this.fl.pos += Math.round((this.fl.tempo / 60) * this.fl.ppq * (ms / 1000));
    const job = this.job;
    if (job) {
      if (job.phase === 'preroll' && this.fl.pos >= job.start) {
        job.phase = 'rec';
        this.fl.recording = true;
      }
      if (job.phase === 'rec' && job.end > 0 && this.fl.pos >= job.end) this.finish('end');
    }
    this.pushState();
  }

  finish(reason) {
    const job = this.job;
    this.job = null;
    this.fl.playing = false;
    this.fl.recording = false;
    this.recorded.push({ from: job.from, to: this.fl.pos });
    this.pushState();
    this.emit('done', { id: job.id, kind: job.kind, reason, start: String(job.start), from: String(job.from), end: String(this.fl.pos) });
  }

  pushState() {
    if (!this.connected) return;
    this.emit('state', {
      playing: this.fl.playing,
      recording: this.fl.recording,
      songMode: true,
      armed: this.fl.armed,
      tempo: this.fl.tempo,
      pos: this.fl.pos,
      bar: Math.floor(this.fl.pos / (this.fl.ppq * 4)) + 1,
      job: this.job ? `${this.job.kind}:${this.job.phase}` : '',
    });
  }
}
