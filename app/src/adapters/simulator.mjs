// A pretend FL Studio, so the overlay can be tried (and tested) without FL.
// It behaves like device_AutioEngineer.py on top of a fake transport.

import { Emitter } from './emitter.mjs';
import { reading } from '../core/plugincontrol/knobs.mjs';
import { flSupport } from '../core/versions.mjs';

export class SimulatorAdapter extends Emitter {
  constructor({ timers = globalThis, tempo = 140, ppq = 96 } = {}) {
    super();
    this.timers = timers;
    this.fl = { playing: false, recording: false, pos: 0, tempo, ppq, armed: [{ index: 1, name: 'Lead Vox' }] };
    this.job = null;
    this.recorded = [];
    this.connected = false;
    this.mixer = [['Master', 0], ['Lead Vox', 1], ['Double', 2], ['Ad-libs', 3], ['Beat', 4]].map(([name, index]) => ({ index, name, db: 0, pan: 0, muted: false, solo: false, width: 0, eq: [{ gain: 0, freq: 100 }, { gain: 0, freq: 1000 }, { gain: 0, freq: 8000 }] }));
    this.rack = ['Kick', 'Clap', 'Hat', 'Open Hat', '808'].map((name, index) => ({ index, name, type: 0 }));
    // Plugins to try requests on: [control, position, reading]
    const ms = (max) => (v) => `${(max * v).toFixed(1)} ms`;
    const pct = (v) => `${Math.round(v * 100)}%`;
    this.plugs = [
      { index: 1, slot: 0, name: 'Auto-Tune Pro', mix: 1, knobs: [['Retune Speed', 0.1, (v) => (v * 400).toFixed(0)], ['Humanize', 0.2, (v) => (v * 100).toFixed(0)], ['Mix', 1, pct]] },
      { index: 1, slot: 1, name: 'Fruity Compressor', mix: 1, knobs: [['Threshold', 0.8, (v) => `${(v * 60 - 60).toFixed(1)} dB`], ['Ratio', 0.1, (v) => `${(1 + 29 * v).toFixed(1)}:1`], ['Gain', 0.5, (v) => `${(v * 60 - 30).toFixed(1)} dB`], ['Attack', 0.05, ms(400)], ['Release', 0.05, ms(4000)]] },
      { index: 1, slot: 2, name: 'Fruity Reeverb 2', mix: 1, knobs: [['Low cut', 0.1, (v) => `${(v * 3000).toFixed(0)} Hz`], ['Decay', 0.2, (v) => `${(0.1 + v * 19.9).toFixed(1)} s`], ['Predelay', 0, ms(1000)], ['Wet level', 0.3, pct]] },
    ];
    this.patterns = []; // { pat, name, rows: { channel: hits } }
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

  // --- mixer and pattern orders, answered like the FL script does ---
  async list(name) {
    return name === 'plugins' ? this.plugs.map(({ index, slot, name: n }) => ({ index, slot, name: n })) : structuredClone(name === 'tracks' ? this.mixer : this.rack);
  }

  async order(type, f = {}) {
    const track = this.mixer.find((t) => t.index === f.track);
    const pattern = this.patterns.find((p) => p.pat === Number(f.pat));
    const recording = this.job || this.fl.recording;
    if (/pattern|steps/.test(type) && type !== 'namepattern' && recording) throw new Error('Not while recording. Stop the take first.');
    const swap = (key, value) => {
      const prev = Number(track[key]);
      track[key] = value;
      return { prev: String(prev) };
    };
    const plug = f.plugin && this.plugs.find((p) => p.index === f.index && p.slot === f.slot && p.name === f.plugin);
    if (f.plugin && !plug) throw new Error('That plugin isn\'t where it was. Try again.');
    switch (type) {
      case 'knobs': return { ...Object.fromEntries(plug.knobs.map(([name, v, text], i) => [`k${String(i).padStart(2, '0')}`, `${i}:${v.toFixed(5)}:${text(v).replaceAll(':', ' ')}:${name}`])), next: '-1' };
      case 'turnknob': {
        const k = plug.knobs[f.param];
        const [, before, text] = k;
        const read = (v) => reading(text(v)).n;
        k[1] = Math.min(1, Math.max(0, 'by' in f ? before + Number(f.by) : 'value' in f ? Number(f.value) : before));
        if ('goal' in f) {
          const steps = Array.from({ length: 4001 }, (_, i) => i / 4000);
          k[1] = steps.reduce((a, b) => (Math.abs(read(b) - f.goal) < Math.abs(read(a) - f.goal) ? b : a));
          if (Math.abs(read(k[1]) - f.goal) > Math.max(1, Math.abs(f.goal) * 0.15)) { k[1] = before; throw new Error(`It only goes from ${read(0)} to ${read(1)}.`); }
        }
        return { prev: String(before), was: text(before), value: String(k[1]), now: text(k[1]) };
      }
      case 'look': return { window: 'Fruity Compressor (Insert 1)', plugin: 'Fruity Compressor', index: '1', slot: '1', hint: '' };
      case 'plugmix': { const prev = String(plug.mix); plug.mix = Number(f.level); return { prev, level: String(plug.mix) }; }
      case 'nudge': {
        const was = track.db;
        track.db = Math.min(5.6, Math.round((track.db + Number(f.db)) * 10) / 10);
        return { prev: String(was), was: was.toFixed(1), db: track.db.toFixed(1) };
      }
      case 'setvol': return { ...swap('db', Number(f.value)), db: track.db.toFixed(1) };
      case 'setpan': return swap('pan', Number(f.value));
      case 'setmute': return swap('muted', Boolean(Number(f.on)));
      case 'setsolo': return swap('solo', Boolean(Number(f.on)));
      case 'setwidth': return swap('width', Number(f.value));
      case 'settempo': {
        const prev = String(this.fl.tempo);
        this.fl.tempo = Number(f.bpm);
        this.pushState();
        return { prev, bpm: String(this.fl.tempo) };
      }
      case 'seteq': {
        const band = track.eq[f.band];
        const r = { prevgain: String(band.gain), prevfreq: String(band.freq), was: band.gain.toFixed(1) };
        band.gain = Math.max(-18, Math.min(18, band.gain + Number(f.db)));
        if (Number(f.hz)) band.freq = Number(f.hz);
        return { ...r, db: band.gain.toFixed(1), hz: String(band.freq) };
      }
      case 'puteq': track.eq[f.band] = { gain: Number(f.gain), freq: Number(f.freq) }; return {};
      case 'newpattern': {
        const pat = this.patterns.length + 1;
        this.patterns.push({ pat, name: f.name, rows: {} });
        return { pat: String(pat), prevname: `Pattern ${pat}` };
      }
      case 'steps': pattern.rows[f.ch] = f.hits; return {};
      case 'clearsteps': delete pattern.rows[f.ch]; return {};
      case 'namepattern': pattern.name = f.name; return {};
      case 'playpattern': this.fl.playing = true; this.pushState(); return {};
      default: throw new Error(`Unknown order ${type}`);
    }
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
