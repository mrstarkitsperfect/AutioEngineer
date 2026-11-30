import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLStudioAdapter } from '../src/adapters/flstudio.mjs';
import { SimulatorAdapter } from '../src/adapters/simulator.mjs';
import { Session } from '../src/core/session.mjs';
import { toSysex, fromSysex } from '../src/core/protocol.mjs';

function fakeMidi() {
  const sent = [];
  const listeners = [];
  const out = { name: 'AutioEngineer to FL', send: (d) => sent.push(fromSysex(d)) };
  const inp = {
    name: 'AutioEngineer from FL',
    addEventListener: (_n, cb) => listeners.push(cb),
    removeEventListener: () => {},
  };
  return {
    access: { outputs: new Map([['o', out], ['x', { name: 'Some Keyboard', send() {} }]]), inputs: new Map([['i', inp]]) },
    sent,
    fromFl: (type, fields) => listeners.forEach((cb) => cb({ data: toSysex(type, fields) })),
  };
}

const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {} };

test('FL adapter finds the ports, says hello and reads the version', () => {
  const midi = fakeMidi();
  let clock = 0;
  const a = new FLStudioAdapter({ midiAccess: midi.access, timers: noTimers, now: () => clock });
  let connected = null;
  a.on('connected', (i) => { connected = i; });
  a.start();
  assert.deepEqual(a.portStatus(), { toFl: true, fromFl: true });
  assert.equal(midi.sent[0].type, 'hello');
  midi.fromFl('hello', { major: 25, ppq: 96, api: 33, version: 'Producer Edition v25.2.0' });
  assert.equal(connected.support.label, 'FL Studio 2025');
  assert.equal(connected.support.status, 'supported');
  let state;
  a.on('state', (s) => { state = s; });
  midi.fromFl('state', { armed: '3:Lead Vox', playing: 0, recording: 0, tempo: 140, pos: 0, bar: 1 });
  assert.deepEqual(state.armed, [{ index: 3, name: 'Lead Vox' }]);
  // goes offline when FL stops answering
  let gone = false;
  a.on('disconnected', () => { gone = true; });
  clock = 10000;
  a.heartbeat();
  assert.equal(gone, true);
});

test('FL adapter + session: full punch-in round trip', () => {
  const midi = fakeMidi();
  const a = new FLStudioAdapter({ midiAccess: midi.access, timers: noTimers, now: () => 0 });
  const s = new Session({ adapter: a, timers: noTimers });
  a.start();
  midi.fromFl('hello', { major: 26, ppq: 96 });
  midi.fromFl('state', { armed: '3:Lead Vox' });
  s.setStyle('punch-in');
  s.setPunch(9, 11);
  assert.equal(s.go(), true);
  const punch = midi.sent.find((m) => m.type === 'punch');
  assert.equal(punch.fields.start, String(8 * 384));
  midi.fromFl('done', { id: punch.fields.id, kind: 'punch', reason: 'end', end: String(10 * 384) });
  assert.equal(s.phase, 'review');
});

test('Simulator behaves like FL: pre-roll, drop in, punch out', () => {
  const timers = { setInterval: () => 0, clearInterval() {}, setTimeout: (fn) => fn(), clearTimeout() {} };
  const sim = new SimulatorAdapter({ timers });
  const s = new Session({ adapter: sim, timers, options: { preRollBars: 1 } });
  sim.start();
  assert.equal(s.phase, 'ready');
  s.setStyle('punch-in');
  s.setPunch(3, 4);
  s.go();
  assert.equal(sim.fl.recording, false, 'pre-roll is not recorded');
  for (let i = 0; i < 200 && s.phase !== 'review'; i++) sim.tick(50);
  assert.equal(s.phase, 'review');
  const rec = sim.recorded[0];
  assert.equal(rec.from, 384, 'rolled back one bar');
  assert.ok(rec.to >= 3 * 384, 'punched out at bar 4');
});

test('FL adapter explains which side of the link is broken', () => {
  const midi = fakeMidi();
  const a = new FLStudioAdapter({ midiAccess: midi.access, timers: noTimers, now: () => 0 });
  a.start();
  assert.match(a.diagnosis().text, /nothing comes back from FL/);
  midi.fromFl('state', { heard: 0, armed: '' });
  assert.match(a.diagnosis().text, /does not hear the app/);
  midi.fromFl('hello', { major: 26, script: '0.1.1' });
  assert.equal(a.diagnosis().ok, true);
  assert.equal(a.stats.script, '0.1.1');
  const none = new FLStudioAdapter({ midiAccess: { inputs: new Map(), outputs: new Map() }, timers: noTimers });
  none.start();
  assert.match(none.diagnosis().text, /missing loopMIDI ports/);
});
