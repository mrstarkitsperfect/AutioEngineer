// FL Studio adapter: talks to fl-script/AutioEngineer/device_AutioEngineer.py
// over two virtual MIDI ports (loopMIDI on Windows, IAC Driver on macOS).

import { Emitter } from './emitter.mjs';
import { toSysex, fromSysex, parseState } from '../core/protocol.mjs';
import { flSupport } from '../core/versions.mjs';
import { Requests } from './requests.mjs';

// The FL script version this app expects (fl-script/AutioEngineer/device_AutioEngineer.py).
export const SCRIPT_VERSION = '0.3.0';

const MIXER_SINCE = [0, 2, 0]; // first script version that takes mixer and pattern orders

export const DEFAULT_PORTS = { toFl: 'AutioEngineer to FL', fromFl: 'AutioEngineer from FL' };

export class FLStudioAdapter extends Emitter {
  constructor({ midiAccess, ports = DEFAULT_PORTS, timers = globalThis, now = () => Date.now() } = {}) {
    super();
    this.midi = midiAccess;
    this.ports = { ...DEFAULT_PORTS, ...ports };
    this.timers = timers;
    this.now = now;
    this.output = null;
    this.input = null;
    this.connected = false;
    this.lastHeard = 0;
    this.state = {};
    this.info = null;
    // For the connection check in the app: who hears whom.
    this.stats = { sent: 0, received: 0, flHeard: 0, lastType: '', lastAt: 0 };
    this.requests = new Requests({ send: (type, fields) => this.send(type, fields), timers });
    this.onMessage = (e) => this.receive(e.data);
  }

  capabilities() {
    return {
      name: 'FL Studio',
      armDetect: true,
      record: true,
      punch: true,
      markers: true,
      createTracks: false, // FL scripting can't create tracks; the artist arms an insert
      loadPlugins: false, // comes with the Bridge plugin
    };
  }

  // Why mixer and pattern orders can't work right now, or '' when they can.
  ordersBlocked() {
    if (!this.connected) return 'FL Studio is not connected yet.';
    const have = String(this.info?.script || '0').split('.').map(Number);
    const i = MIXER_SINCE.findIndex((v, n) => (have[n] || 0) !== v);
    if (i >= 0 && (have[i] || 0) < MIXER_SINCE[i]) return 'FL is running an older AutioEngineer script. Open Settings, click "Install it for me", then restart FL Studio.';
    return '';
  }

  // Mixer and pattern orders: resolves with FL's answer, rejects with a plain reason.
  order(type, fields) {
    const blocked = this.ordersBlocked();
    return blocked ? Promise.reject(new Error(blocked)) : this.requests.order(type, fields);
  }

  // 'tracks' (mixer) or 'channels' (Channel Rack)
  list(name) {
    const blocked = this.ordersBlocked();
    return blocked ? Promise.reject(new Error(blocked)) : this.requests.list(name);
  }

  // Which ports exist right now (for the setup screen and diagnostics).
  listPorts() {
    const names = (map) => (map ? [...map.values()].map((p) => p.name) : []);
    return { inputs: names(this.midi?.inputs), outputs: names(this.midi?.outputs) };
  }

  // Plain-English reading of the stats, for the connection card.
  diagnosis() {
    const st = this.stats;
    if (!this.midi) return { ok: false, text: 'The app was not allowed to use MIDI. Restart AutioEngineer.' };
    if (!this.output || !this.input) return { ok: false, text: `Create the missing loopMIDI port${!this.output && !this.input ? 's' : ''} with exactly these names, then click Test connection.` };
    if (this.connected) return { ok: true, text: 'Connected. FL Studio and AutioEngineer hear each other.' };
    if (st.received === 0) {
      return {
        ok: false,
        text: 'The app is sending, but nothing comes back from FL Studio. In FL, open View > Script output and pick AutioEngineer. If it is not listed, the script is not running: check the Input port\'s Controller type. If it says "Output port NOT assigned", set the Output port number to match the Input.',
      };
    }
    if (st.flHeard === 0) return { ok: false, text: 'FL Studio is talking, but it does not hear the app. In FL\'s MIDI settings, the Input "AutioEngineer to FL" must be Enabled with Controller type AutioEngineer.' };
    return { ok: false, text: 'Both sides are talking. Waiting for FL to answer hello…' };
  }

  findPort(map, wanted) {
    if (!map) return null;
    const w = wanted.toLowerCase();
    for (const port of map.values()) if ((port.name || '').toLowerCase().includes(w)) return port;
    return null;
  }

  start() {
    this.bindPorts();
    this.helloTimer = this.timers.setInterval(() => this.heartbeat(), 1000);
    if (this.midi) this.midi.onstatechange = () => this.bindPorts();
    this.sayHello();
  }

  stopAdapter() {
    this.requests.failAll('The connection to FL Studio was closed.');
    if (this.helloTimer) this.timers.clearInterval(this.helloTimer);
    if (this.input) this.input.removeEventListener?.('midimessage', this.onMessage);
  }

  bindPorts() {
    const out = this.findPort(this.midi?.outputs, this.ports.toFl);
    const inp = this.findPort(this.midi?.inputs, this.ports.fromFl);
    if (inp !== this.input) {
      if (this.input) this.input.removeEventListener?.('midimessage', this.onMessage);
      this.input = inp;
      if (inp) inp.addEventListener('midimessage', this.onMessage);
    }
    this.output = out;
    this.emit('ports', { toFl: Boolean(out), fromFl: Boolean(inp) });
  }

  portStatus() {
    return { toFl: Boolean(this.output), fromFl: Boolean(this.input) };
  }

  heartbeat() {
    if (this.connected && this.now() - this.lastHeard > 4000) {
      this.connected = false;
      this.emit('disconnected');
    }
    if (!this.connected) {
      this.bindPorts();
      this.sayHello();
    }
  }

  sayHello() {
    this.send('hello');
  }

  send(type, fields = {}) {
    if (!this.output) return false;
    try {
      this.output.send(toSysex(type, fields));
    } catch (err) {
      this.stats.sendError = String(err && err.message ? err.message : err);
      return false;
    }
    this.stats.sent += 1;
    return true;
  }

  receive(data) {
    const msg = fromSysex(data);
    if (!msg) return;
    this.lastHeard = this.now();
    const { type, fields } = msg;
    this.stats.received += 1;
    this.stats.lastType = type;
    this.stats.lastAt = this.lastHeard;
    if (fields.heard !== undefined) this.stats.flHeard = Number(fields.heard) || 0;
    if (fields.script) this.stats.script = fields.script;
    if (type === 'hello') {
      this.info = {
        script: fields.script,
        api: Number(fields.api),
        major: Number(fields.major),
        minor: Number(fields.minor),
        version: fields.version,
        ppq: Number(fields.ppq) || 96,
        support: flSupport(fields.major),
      };
      if (!this.connected) {
        this.connected = true;
        this.emit('connected', this.info);
      } else {
        this.emit('state', this.info);
      }
      return;
    }
    if (!this.connected) {
      // The script was already running (app restarted): ask who it is.
      this.sayHello();
      return;
    }
    if (type === 'state' || type === 'pos') {
      this.state = parseState(fields, this.state);
      this.emit('state', this.state);
    } else if (type === 'done') {
      this.emit('done', fields);
    } else if (this.requests.receive(type, fields)) {
      // answered whoever asked
    } else if (type === 'error') {
      this.emit('error', fields);
    } else if (type === 'bye') {
      this.connected = false;
      this.emit('disconnected');
    }
  }
}
