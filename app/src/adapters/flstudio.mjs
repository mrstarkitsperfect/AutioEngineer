// FL Studio adapter: talks to fl-script/AutioEngineer/device_AutioEngineer.py
// over two virtual MIDI ports (loopMIDI on Windows, IAC Driver on macOS).

import { Emitter } from './emitter.mjs';
import { toSysex, fromSysex, parseState } from '../core/protocol.mjs';
import { flSupport } from '../core/versions.mjs';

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

  // Which ports exist right now (for the setup screen and diagnostics).
  listPorts() {
    const names = (map) => (map ? [...map.values()].map((p) => p.name) : []);
    return { inputs: names(this.midi?.inputs), outputs: names(this.midi?.outputs) };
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
    this.output.send(toSysex(type, fields));
    return true;
  }

  receive(data) {
    const msg = fromSysex(data);
    if (!msg) return;
    this.lastHeard = this.now();
    const { type, fields } = msg;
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
    } else if (type === 'error') {
      this.emit('error', fields);
    } else if (type === 'bye') {
      this.connected = false;
      this.emit('disconnected');
    }
  }
}
