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

test('orders and lists: answers find who asked, old scripts and silence are explained', async () => {
  const midi = fakeMidi();
  const queue = [];
  const timers = { ...noTimers, setTimeout: (fn) => queue.push(fn) };
  const a = new FLStudioAdapter({ midiAccess: midi.access, timers, now: () => 0 });
  a.start();
  await assert.rejects(a.order('setmute', {}), /not connected/);
  midi.fromFl('hello', { major: 21, ppq: 96, script: '0.1.2' });
  await assert.rejects(a.list('tracks'), /older AutioEngineer script/);
  midi.fromFl('hello', { major: 21, ppq: 96, script: '0.3.0' });

  const mute = a.order('setmute', { track: 3, on: 1 });
  const pan = a.order('setpan', { track: 3, value: 0.5 });
  const [m, p] = midi.sent.slice(-2);
  midi.fromFl('did', { id: p.fields.id, ok: 0, message: 'nope' });
  midi.fromFl('did', { id: m.fields.id, ok: 1, prev: 0 });
  assert.equal((await mute).prev, '0');
  await assert.rejects(pan, /nope/);

  const list = a.list('tracks');
  assert.equal(midi.sent.at(-1).type, 'gettracks');
  midi.fromFl('tracks', { part: 0, parts: 2, i00: '0:0.0:0.00:0:Master', i01: '3:-1.5:-0.20:1:Lead: Vox' });
  midi.fromFl('tracks', { part: 1, parts: 2, i00: '4:0.0:0.00:0:Beat' });
  assert.deepEqual((await list)[1], { index: 3, db: -1.5, pan: -0.2, muted: true, name: 'Lead: Vox' });
  assert.equal((await list).length, 3);

  const silent = a.order('setmute', { track: 3, on: 1 });
  queue.at(-1)();
  await assert.rejects(silent, /did not answer/);
});

test('FL 2026 answers on the "to FL" cable: heard once, and never by our own echo', () => {
  const cable = (name) => {
    const on = new Set();
    return { name, on, say: (type, fields) => [...on].forEach((cb) => cb({ data: toSysex(type, fields) })), addEventListener: (_n, cb) => on.add(cb), removeEventListener: (_n, cb) => on.delete(cb), close: () => assert.fail('never close a MIDI input') };
  };
  const to = cable('AutioEngineer to FL');
  const from = cable('AutioEngineer from FL');
  // loopMIDI: what goes into a cable comes out of it again
  const out = { name: to.name, send: (d) => [...to.on].forEach((cb) => cb({ data: d })) };
  let clock = 0;
  const a = new FLStudioAdapter({ midiAccess: { outputs: new Map([['o', out]]), inputs: new Map([['a', to], ['b', from]]) }, timers: noTimers, now: () => clock });
  let connected = 0;
  let states = 0;
  a.on('connected', () => { connected += 1; });
  a.on('state', () => { states += 1; });
  a.start();
  a.send('pos', { ticks: 0 });
  assert.equal(a.stats.received, 0, 'our own messages are not FL');
  to.say('hello', { major: 26, script: '0.4.2' });
  assert.equal(connected, 1);
  to.say('state', { playing: 0 });
  from.say('state', { playing: 0 });
  assert.equal(states, 1, 'the same message on both cables counts once');
  clock = 3000; // FL moved to the other cable
  from.say('state', { playing: 0 });
  assert.equal(states, 2);
  a.leave();
  a.stopAdapter();
  assert.equal(to.on.size + from.on.size, 0);
});
