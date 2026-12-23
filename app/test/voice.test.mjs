import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { address, decide } from '../src/core/voice/heard.mjs';
import { RATE, features, kindOf } from '../src/core/voice/sound.mjs';
import { Listener } from '../src/core/voice/listener.mjs';
import { VoiceHub } from '../src/core/voice/hub.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const wav = (name) => {
  const b = fs.readFileSync(at(`voice/${name}.wav`));
  const from = b.indexOf('data') + 8;
  const out = new Float32Array((b.length - from) >> 1);
  for (let i = 0; i < out.length; i++) out[i] = b.readInt16LE(from + i * 2) / 32768;
  return out;
};
const quiet = (s) => new Float32Array(s * RATE).map(() => (Math.random() - 0.5) * 0.0006);
const tick = () => new Promise((r) => setTimeout(r, 5));

// Held notes with vibrato.
function sung(notes, each) {
  const out = new Float32Array(notes.length * each * RATE);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const u = (t % each) / each;
    phase += (2 * Math.PI * 180 * 2 ** ((notes[Math.floor(t / each)] + 0.3 * Math.sin(2 * Math.PI * 5.5 * t)) / 12)) / RATE;
    for (let h = 1; h < 9; h++) out[i] += (0.12 / h) * Math.sin(h * phase) * Math.min(1, u * 12, (1 - u) * 12);
  }
  return out;
}

test('knows when it was named, however the name was written down', () => {
  for (const [raw, text] of [
    ['Audio, turn my vocal up to decibels.', 'turn my vocal up 2 decibels'],
    ['"Hey, audio, mute the beat."', 'mute the beat'],
    ['Artio set the temple to 92.', 'set the tempo to 92'],
    ['Orteo punch me in at Bar 9.', 'punch me in at Bar 9'],
    ['Yo-Oto make a dark trap beat', 'make a dark trap beat'],
    ['Turn the high hats down a little "autio".', 'Turn the hi hats down a little'],
    ['Audio and do that.', 'undo that'],
    ['Engineer, solo my vocal.', 'solo my vocal'],
  ]) assert.deepEqual(address(raw), { named: true, text }, raw);
  for (const raw of ['I think the audio sounds pretty good', 'Audio is crackling', 'My engineer turned it up', 'Auto tune is on', 'Adios, see you', 'Order me a coke', 'Other than that', 'What time is it']) assert.equal(address(raw).named, false, raw);
});

test('decides who a sentence was for', () => {
  const d = (o) => decide({ kind: 'talking', seconds: 2, ...o });
  assert.equal(d({ raw: 'Audio, mute the beat' }).do, 'tell');
  assert.equal(d({ raw: 'Audio' }).do, 'wake');
  assert.equal(d({ raw: 'Can you grab me some water' }).do, 'ignore');
  assert.equal(d({ raw: 'a little louder', talking: true }).why, 'conversation');
  assert.equal(d({ raw: 'yeah do it', waiting: true }).do, 'tell');
  assert.equal(d({ raw: 'yeah do it' }).do, 'ignore');
  assert.equal(d({ raw: 'turn it up in the club', kind: 'rapping' }).why, 'rapping');
  assert.equal(d({ raw: 'Thank you.', talking: true }).why, 'noise');
  // A take is sacred: only a short order, by name.
  assert.equal(d({ raw: 'Audio, stop', recording: true }).do, 'tell');
  assert.equal(d({ raw: 'Audio, make a new beat', recording: true }).do, 'ignore');
  assert.equal(d({ raw: 'stop', recording: true }).do, 'ignore');
});

test('tells singing from talking, and rapping by the beat under it', () => {
  assert.equal(kindOf(features(sung([0, 3, 5, 3, 7, 5], 0.5))).kind, 'singing');
  const talk = features(wav('to_a_friend'));
  assert.equal(kindOf(talk).kind, 'talking');
});

test('cuts the microphone into sentences and ignores room noise', async () => {
  const events = [];
  const l = new Listener({ hear: async () => 'words', onEvent: (e) => events.push(e) });
  l.setState({ playing: false, recording: false, tempo: 90 });
  for (const part of [quiet(2), wav('mute_the_beat'), quiet(1.2), wav('to_a_friend'), quiet(1.2), quiet(3)]) for (let i = 0; i < part.length; i += 800) l.feed(part.slice(i, i + 800));
  await tick();
  const said = events.filter((e) => e.t === 'said');
  assert.equal(said.length, 2);
  assert.ok(said.every((e) => e.raw === 'words' && e.kind === 'talking'));
});

test('a long sung hook is never written down', async () => {
  const events = [];
  const l = new Listener({ hear: async () => assert.fail('wrote it down'), onEvent: (e) => events.push(e) });
  l.feed(quiet(1));
  l.feed(sung([0, 3, 5, 3, 7, 5, 3, 0], 0.5));
  l.feed(quiet(1));
  await tick();
  const said = events.find((e) => e.t === 'said');
  assert.equal(said.kind, 'singing');
  assert.equal(said.raw, null);
});

test('uses the mic FL gets when the Bridge hears it, and Windows otherwise', async () => {
  class Links {
    static pickVocal(l) { return l[0] || null; }
    bridges = [{ id: 'b1', hears: true }];
    orders = [];
    list() { return this.bridges; }
    request(id, o) { this.orders.push([id, o.t, o.on]); return Promise.resolve({ ok: true }); }
  }
  const got = [];
  const makeWorker = () => ({
    on(name, fn) { if (name === 'message') setImmediate(() => fn({ t: 'ready' })); },
    postMessage: (m) => got.push(m), terminate() {},
  });
  const links = new Links();
  const events = [];
  const hub = new VoiceHub({ bridges: links, onEvent: (e) => events.push(e), makeWorker });
  assert.equal((await hub.start()).ok, true);
  assert.deepEqual(links.orders, [['b1', 'listen', true]]);
  const sound = new Float32Array(800).fill(0.1);
  hub.micSound(sound);
  assert.equal(events.at(-1).from, 'windows');
  hub.setState({ playing: true }); // old takes playing back don't prove the mic is there
  hub.bridgeSound({ id: 'b1', point: 'in', rate: RATE, pcm: sound });
  assert.equal(hub.from, 'windows');
  hub.setState({ playing: false });
  hub.bridgeSound({ id: 'b1', point: 'in', rate: RATE, pcm: sound });
  assert.equal(events.at(-1).from, 'fl');
  const before = got.length;
  hub.micSound(sound); // never both at once
  assert.equal(got.length, before);
  hub.stop();
  assert.deepEqual(links.orders.at(-1), ['b1', 'listen', false]);
});

test('hears real sentences with the shipped model, in its own thread', async () => {
  const events = [];
  const hub = new VoiceHub({ model: at('../models/moonshine-tiny'), bridges: { list: () => [], request() {}, constructor: { pickVocal: () => null } }, onEvent: (e) => events.push(e) });
  const r = await hub.start();
  assert.equal(r.ok, true, r.error);
  try {
    for (const part of [quiet(1), wav('mute_the_beat'), quiet(1.2), wav('stop'), quiet(1.2), wav('to_a_friend'), quiet(1.2)]) hub.micSound(part);
    const said = () => events.filter((e) => e.t === 'said');
    for (let i = 0; i < 400 && said().length < 3; i++) await new Promise((ok) => setTimeout(ok, 50));
    const orders = said().map((e) => decide(e)).map((d) => (d.do === 'tell' ? d.text.toLowerCase() : d.do));
    assert.deepEqual(orders, ['mute the beat', 'stop', 'ignore']);
  } finally { hub.stop(); }
});
