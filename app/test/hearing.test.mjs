import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { measure } from '../src/core/hearing/measure.mjs';
import { balance, judge } from '../src/core/hearing/opinion.mjs';
import { Ears } from '../src/core/hearing/ears.mjs';
import { Engineer } from '../src/core/engineer.mjs';
import { Autio } from '../src/core/autio/autio.mjs';
import { Session } from '../src/core/session.mjs';
import { SimulatorAdapter } from '../src/adapters/simulator.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const noTimers = { setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {} };
const RATE = 16000;
const voice = ['mute_the_beat', 'to_a_friend', 'stop'].flatMap((name) => {
  const b = fs.readFileSync(at(`voice/${name}.wav`));
  const from = b.indexOf('data') + 8;
  return Array.from({ length: (b.length - from) >> 1 }, (_, i) => (b.readInt16LE(from + i * 2) / 32768) * 0.4);
});
// Boost one spot, like a bell on an EQ.
function bell(x, hz, db, q = 1) {
  const A = 10 ** (db / 40);
  const w = (2 * Math.PI * hz) / RATE;
  const al = Math.sin(w) / (2 * q);
  const a0 = 1 + al / A;
  const [b0, b1, b2, a1, a2] = [1 + al * A, -2 * Math.cos(w), 1 - al * A, -2 * Math.cos(w), 1 - al / A].map((v) => v / a0);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return x.map((v) => { const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; return y; });
}
const hear = (x) => measure({ left: Float32Array.from(x), rate: RATE });
const problems = (x) => judge(hear(x), 'vocal').map((f) => f.problem);

test('loudness follows the broadcast standard', () => {
  const tone = Float32Array.from({ length: 48000 * 3 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 997 * i) / 48000));
  const m = measure({ left: tone, rate: 48000 });
  assert.ok(Math.abs(m.lufs + 20) < 0.2, String(m.lufs));
  assert.ok(Math.abs(m.peak + 20) < 0.2, String(m.peak));
  assert.equal(hear(new Float32Array(RATE * 3)).heard, false);
});

test('leaves a clean voice alone and catches what is plainly wrong', () => {
  assert.deepEqual(problems(voice), []);
  assert.ok(problems(bell(voice, 320, 14)).includes('MUDDY'));
  assert.ok(problems(bell(voice, 3200, 16)).includes('HARSH'));
  assert.ok(problems(voice.map((v) => Math.max(-1, Math.min(1, v * 15)))).includes('CLIP'));
  const [mud] = judge(hear(bell(voice, 320, 14)), 'vocal').filter((f) => f.problem === 'MUDDY');
  assert.ok(mud.move.hz > 250 && mud.move.hz < 420 && mud.move.db < 0, JSON.stringify(mud));
});

test('the vocal against the song', () => {
  assert.equal(balance(-26, -14).problem, 'BURIED');
  assert.equal(balance(-14, -14).problem, 'TOOLOUD');
  assert.equal(balance(-18, -14), null);
});

// A Bridge that plays a sound to whoever listens.
function fakeBridges(sounds) {
  const eq = [{ db: 0, hz: 100 }, { db: 0, hz: 1000 }, { db: 0, hz: 8000 }];
  const link = {
    orders: [],
    bridges: Object.keys(sounds).map((track) => ({ id: track, track, hears: true, eq })),
    async request(id, o) {
      link.orders.push(o);
      if (o.t === 'getEq') return { ok: true, eq: structuredClone(eq) };
      if (o.t === 'eq') { Object.assign(eq[o.band], { db: o.db, hz: o.hz }); return { ok: true, eq }; }
      if (o.t === 'listen' && o.on) setImmediate(() => { for (let i = 0; i < sounds[id].length; i += 1600) ears.sound({ id, point: 'out', rate: RATE, channels: 1, pcm: Float32Array.from(sounds[id].slice(i, i + 1600)) }); });
      return { ok: true };
    },
  };
  const ears = new Ears(link);
  return { eq, link, ears: { bridges: () => link.bridges, request: link.request, listen: (o) => ears.listen({ ...o, seconds: 2, patience: 1 }) } };
}

function studio(sounds, api = 27) {
  const adapter = new SimulatorAdapter({ timers: noTimers });
  const session = new Session({ adapter, timers: noTimers, saved: { lines: [] } });
  adapter.connected = true;
  adapter.emit('connected', { ppq: 96 });
  adapter.pushState();
  session.daw.api = api; // FL 21: its own EQ can't be turned by a script
  const autio = new Autio(fs.readFileSync(at('../src/core/autio/autio.bin')));
  const fake = fakeBridges(sounds);
  const engineer = new Engineer({ session, adapter, ears: fake.ears, askAi: async (r) => autio.ask(r), lyrics: { get: () => '', set() {} } });
  return { ...fake, engineer, last: () => engineer.messages.at(-1) };
}

test('"how does my vocal sound" listens, explains, and fixes it on FL 21 with an undo', async () => {
  const { engineer, last, eq } = studio({ 'Lead Vox': bell(voice, 320, 14) });
  await engineer.tell('do my vocals sound good');
  assert.match(last().text, /I listened to Lead Vox .*muddy near/);
  assert.equal(last().planState, 'waiting');
  await engineer.tell('do it');
  assert.ok(eq[1].db < 0, JSON.stringify(eq));
  assert.match(last().text, /Lead Vox EQ -/);
  await engineer.tell('undo');
  assert.equal(eq[1].db, 0);
});

test('a plain EQ request goes to the Bridge on FL 21, or says what it needs', async () => {
  const { engineer, last, eq } = studio({ 'Lead Vox': voice });
  await engineer.tell('take some highs off my vocal');
  assert.ok(eq[2].db < 0, last().text);
  await engineer.tell('take some highs off the beat');
  assert.match(last().text, /Put the AutioEngineer Bridge on Beat/);
});

test('listening without a Bridge or without sound says so', async () => {
  const none = studio({});
  await none.engineer.tell('listen to the mix');
  assert.match(none.last().text, /Bridge/);
  const quiet = studio({ Master: [0, 0, 0] });
  await quiet.engineer.tell('listen to the mix');
  assert.match(quiet.last().text, /didn't hear anything on Master/);
});

test('a Bridge too old to send sound is named, not blamed on silence', async () => {
  const { engineer, last, link } = studio({ 'Lead Vox': voice, Master: voice });
  for (const b of link.bridges) Object.assign(b, { hears: false, version: '0.2.0' });
  await engineer.tell('listen to the mix');
  assert.match(last().text, /older version \(0\.2\.0\).*Reinstall/);
  await engineer.tell('do my vocals sound good');
  assert.match(last().text, /older version \(0\.2\.0\)/);
});
