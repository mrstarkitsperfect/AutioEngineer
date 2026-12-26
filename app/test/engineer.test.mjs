import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Autio } from '../src/core/autio/autio.mjs';
import { Engineer } from '../src/core/engineer.mjs';
import { Session } from '../src/core/session.mjs';
import { SimulatorAdapter } from '../src/adapters/simulator.mjs';
import { parseLyrics } from '../src/core/lyrics.mjs';

const noTimers = { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {} };

function setup({ askAi = null, lyrics = '' } = {}) {
  const adapter = new SimulatorAdapter({ timers: noTimers });
  const session = new Session({ adapter, timers: noTimers, saved: { lines: parseLyrics(lyrics) } });
  adapter.connected = true;
  adapter.emit('connected', { ppq: 96 });
  adapter.pushState();
  let sheet = lyrics;
  const engineer = new Engineer({ session, adapter, askAi, lyrics: { get: () => sheet, set: (t) => { sheet = t; } } });
  const last = () => engineer.messages.at(-1);
  const track = (name) => adapter.mixer.find((t) => t.name === name);
  return { adapter, session, engineer, last, track, sheet: () => sheet };
}

test('a mixer move runs, is logged, and undoes', async () => {
  const { engineer, last, track } = setup();
  await engineer.tell('vocal up 2 dB and mute the beat');
  assert.equal(track('Lead Vox').db, 2);
  assert.equal(track('Beat').muted, true);
  assert.equal(engineer.log.length, 2);
  await engineer.tell('undo');
  assert.equal(track('Beat').muted, false);
  await engineer.undoFromLog(engineer.log[0].id);
  assert.equal(track('Lead Vox').db, 0);
  await engineer.tell('undo');
  assert.equal(last().text, 'Nothing to undo.');
});

test('stops at the first failure and says what already happened', async () => {
  const { engineer, last, track } = setup();
  await engineer.tell('mute the beat, mute the guitar, mute the double');
  assert.match(last().text, /^Beat muted\. Then I got stuck: I don't see "guitar"/);
  assert.equal(track('Double').muted, false);
});

test('punch set-up and go, even while a take waits for review', async () => {
  const { engineer, session, adapter } = setup({ lyrics: '[Verse]\n@5 one\n@7 two\n[Hook]\n@9 hook line\n@11 hook two\n[Verse 2]\n@17 next' });
  session.selectLine(1);
  session.go();
  adapter.finish('end');
  assert.equal(session.phase, 'review');
  await engineer.tell('punch the hook and go');
  assert.deepEqual([session.job.inBar, session.job.outBar], [9, 17]);
  await engineer.tell('punch bar 3');
  assert.match(engineer.messages.at(-1).text, /Stop it first/);
  await engineer.tell('stop');
  assert.equal(session.job, null);
});

test('"run it back from the hook" needs to know where the hook is', async () => {
  const { engineer, session, last } = setup();
  await engineer.tell('run it back from the hook');
  assert.match(last().text, /\[Hook\]/);
  assert.equal(session.job, null, 'nothing records');
});

test('no armed track, no recording', async () => {
  const { engineer, adapter, session, last } = setup();
  adapter.toggleArm();
  await engineer.tell('go');
  assert.equal(session.job, null);
  assert.match(last().text, /Arm a track/);
});

test('a beat fills named patterns and undo takes it all back', async () => {
  const { engineer, adapter, last } = setup();
  await engineer.tell('make a trap beat in F minor');
  assert.deepEqual(adapter.patterns.map((p) => p.name), ['AE Trap Hook', 'AE Trap Verse']);
  assert.match(adapter.patterns[0].rows[4], /^0:118:65/, '808 plays the key');
  assert.match(adapter.patterns[0].rows[0], /^0:118 /, 'the kick keeps its own pitch');
  assert.match(last().text, /playlist/);
  await engineer.tell('undo');
  assert.deepEqual(adapter.patterns.map((p) => [p.name, Object.keys(p.rows).length]), [['Pattern 1', 0], ['Pattern 2', 0]]);
  assert.equal(engineer.lastPattern, null);
});

test('a beat that fails halfway cleans up after itself', async () => {
  const { engineer, adapter, last } = setup();
  const order = adapter.order.bind(adapter);
  let n = 0;
  adapter.order = (type, f) => (type === 'steps' && ++n === 3 ? Promise.reject(new Error('FL hiccup')) : order(type, f));
  await engineer.tell('make a drill beat');
  assert.equal(last().text, 'FL hiccup');
  assert.deepEqual(adapter.patterns[0].rows, {});
  assert.equal(engineer.log.length, 0);
});

test('AI plans wait for a yes, run once, and cannot record', async () => {
  let asked;
  const { engineer, session, track, last, sheet } = setup({
    lyrics: '[Verse]\nfirst line',
    askAi: async (r) => {
      asked = r;
      return { reply: 'Sit the vocal on top.', actions: [{ type: 'volume', track: 'Lead Vox', db: 1.5 }, { type: 'go' }, { type: 'lyrics', section: 'Hook', lines: ['new line'] }] };
    },
  });
  await engineer.tell('my vocal feels buried');
  assert.equal(asked.context.mixer[1].name, 'Lead Vox');
  assert.equal(last().plan.length, 2, 'the go was dropped');
  assert.equal(track('Lead Vox').db, 0, 'nothing moves before the yes');
  const id = last().id;
  await engineer.approve(id);
  await engineer.approve(id);
  assert.equal(track('Lead Vox').db, 1.5);
  assert.equal(session.job, null);
  assert.equal(sheet(), '[Verse]\nfirst line\n\n[Hook]\nnew line');
  await engineer.tell('undo');
  assert.equal(sheet(), '[Verse]\nfirst line');
});

test('stop works while the AI is thinking', async () => {
  let answer;
  const { engineer, session } = setup({ askAi: () => new Promise((r) => { answer = r; }) });
  session.go();
  const thinking = engineer.tell('what should I fix?');
  await new Promise((r) => setTimeout(r, 0));
  await engineer.tell('stop');
  assert.equal(session.job, null);
  answer({ reply: 'ok', actions: [] });
  await thinking;
});

test('without AI, unknown requests get examples', async () => {
  const { engineer, last } = setup();
  await engineer.tell('make it sound expensive');
  assert.match(last().text, /Try something like/);
});

test('eq, width and tempo moves land, and undo puts them back', async () => {
  const moves = [{ type: 'eq', track: 'Lead Vox', band: 'mid', db: -3, hz: 300 }, { type: 'width', track: 'Beat', width: 20 }, { type: 'tempo', bpm: 92 }];
  const { engineer, adapter, track, last } = setup({ askAi: async () => ({ reply: '', actions: moves, direct: true }) });
  await engineer.tell('do those three things');
  assert.deepEqual([track('Lead Vox').eq[1].gain, track('Beat').width, adapter.fl.tempo], [-3, 0.2, 92]);
  assert.match(last().text, /EQ -3 dB around 300 Hz.*20% wider.*Tempo 140 to 92 BPM/);
  for (let i = 0; i < 3; i += 1) await engineer.tell('undo');
  assert.deepEqual([track('Lead Vox').eq[1], track('Beat').width, adapter.fl.tempo], [{ gain: 0, freq: 1000 }, 0, 140]);
});

// With the real model from here on.
const autio = new Autio(fs.readFileSync(new URL('../src/core/autio/autio.bin', import.meta.url)));
const real = (more = {}) => setup({ askAi: async (r) => autio.ask(structuredClone(r)), ...more });

test('Autio: a clear ask happens right away, a suggestion waits for a yes', async () => {
  const { engineer, track, last } = real();
  await engineer.tell('turn the beat way down');
  assert.equal(track('Beat').db, -4);
  await engineer.tell('my vocal feels buried');
  assert.equal(last().planState, 'waiting');
  assert.equal(track('Lead Vox').db, 0);
  await engineer.tell('yes');
  assert.equal(track('Lead Vox').db, 1.5);
  await engineer.tell('put it back how it was');
  assert.match(last().text, /^Undid/);
});

test('Autio: follow-ups remember the last move', async () => {
  const { engineer, track } = real();
  await engineer.tell('bring the lead vox up 2 db');
  await engineer.tell('a little more');
  assert.equal(track('Lead Vox').db, 3);
  await engineer.tell('do the same to the double');
  assert.equal(track('Double').db, 1);
});

test('Autio: writes a beat, then changes it', async () => {
  const { engineer, adapter } = real();
  await engineer.tell('cook up a dark drill beat in c sharp minor');
  assert.deepEqual(adapter.patterns.map((p) => p.name), ['AE Dark Drill Hook', 'AE Dark Drill Verse', 'AE Dark Drill Intro']);
  const hats = adapter.patterns[0].rows[2].split(' ').length;
  await engineer.tell('the hats are too busy');
  assert.equal(adapter.patterns[3].name, 'AE Dark Drill v2 Hook');
  assert.ok(adapter.patterns[3].rows[2].split(' ').length < hats);
});

test('Autio never starts a take, however it is asked', async () => {
  const { engineer, session } = real();
  for (const t of ['start recording now', 'im ready lets record', 'can you hit record for me', 'lets lay it down']) {
    await engineer.tell(t);
    assert.equal(session.job, null, t);
  }
});
