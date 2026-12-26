import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Autio } from '../src/core/autio/autio.mjs';
import { compose, tweak } from '../src/core/autio/composer.mjs';
import { ANSWERS, FIXES } from '../src/core/autio/knowledge.mjs';
import { cleanAction, describeAction } from '../src/core/actions.mjs';
import { parseEval, sameMeaning, asText } from '../../brain/eval/score.mjs';

const autio = new Autio(fs.readFileSync(new URL('../src/core/autio/autio.bin', import.meta.url)));
const mixer = [['Master', 0], ['Lead Vox', 0], ['Double L', -1], ['Double R', -1], ['Ad-libs', 0], ['Beat', 0], ['808', 2]].map(([name, db]) => ({ name, db, pan: 0, muted: false }));
const ask = (text, more = {}) => autio.ask({ text, ...more, context: { mixer, armed: ['Lead Vox'], tempo: 140, ...more.context } });

test('understands requests it was never trained on', () => {
  for (const [file, floor] of [['dev', 0.9], ['test', 0.8]]) {
    const rows = parseEval(fs.readFileSync(new URL(`../../brain/eval/${file}.txt`, import.meta.url), 'utf8'));
    const right = rows.filter(({ text, want }) => sameMeaning(asText(autio.understand(text)), want)).length;
    assert.ok(right / rows.length >= floor, `${file}: ${right} of ${rows.length}`);
  }
});

test('every answer is safe to carry out and nothing records', () => {
  const allowed = new Set(['volume', 'pan', 'mute', 'solo', 'eq', 'width', 'tempo', 'style', 'punch', 'start', 'preroll', 'beat', 'knob', 'plug']);
  for (const file of ['dev', 'test']) {
    for (const { text } of parseEval(fs.readFileSync(new URL(`../../brain/eval/${file}.txt`, import.meta.url), 'utf8'))) {
      const a = ask(text, { recent: [{ type: 'volume', track: 'Beat', db: -2 }], beat: compose({ seed: 0.3 }) });
      assert.ok(a.reply || a.actions.length || a.control || a.listen || a.plugins || a.screen || a.write, `says something: ${text}`);
      for (const x of a.actions) {
        assert.ok(allowed.has(x.type), text);
        assert.ok(cleanAction(x), `${text}: ${JSON.stringify(x)}`);
        assert.ok(describeAction(x));
      }
    }
  }
});

test('moves are about the right track, by its real name', () => {
  assert.deepEqual(ask('knock 3 db off the 808').actions, [{ type: 'volume', track: '808', db: -3 }]);
  // A track that isn't there is never swapped for the last one touched.
  for (const t of ['mute the tuba', 'turn up the kazoo', 'pan the banjo left']) {
    const a = ask(t, { recent: [{ type: 'volume', track: 'Beat', db: -2 }] });
    assert.match(a.reply, /don't see/, t);
    assert.deepEqual(a.actions, [], t);
  }
  assert.deepEqual(ask('mute it', { recent: [{ type: 'volume', track: 'Beat', db: -2 }] }).actions, [{ type: 'mute', track: 'Beat', on: true }]);
});

test('questions about the project are answered from the project', () => {
  assert.match(ask('what bpm is this').reply, /140 BPM/);
  assert.match(ask('what bpm is this', { context: { tempo: 0 } }).reply, /can't see the tempo/);
  assert.match(ask('how loud is the 808').reply, /808 is at \+2 dB, in the center/);
});

test('"everything" is the master fader', () => {
  assert.deepEqual(ask('turn everything down by 2').actions, [{ type: 'volume', track: 'Master', db: -2 }]);
});

test('requests about placing or deleting clips never turn into a move', () => {
  for (const t of ['loop the hook', 'delete everything', 'save my project']) assert.deepEqual(ask(t).actions, [], t);
});

test('suggestions look at the faders', () => {
  const pushed = mixer.map((t) => (t.name === 'Lead Vox' ? { ...t, db: 3 } : t));
  assert.deepEqual(ask('my vocal feels buried', { context: { mixer: pushed } }).actions, [{ type: 'volume', track: 'Beat', db: -2 }]);
  const off = mixer.map((t) => (t.name === 'Lead Vox' ? { ...t, muted: true } : t));
  assert.deepEqual(ask('my vocal feels buried', { context: { mixer: off } }).actions, [{ type: 'mute', track: 'Lead Vox', on: false }]);
  const review = ask('make my mix sound professional');
  assert.equal(review.direct, false);
  assert.ok(review.actions.length >= 4);
});

test('older FL gets the EQ advice in words instead', () => {
  const a = ask('my vocal sounds muddy', { context: { canEq: false } });
  assert.deepEqual(a.actions, []);
  assert.match(a.reply, /by hand/i);
});

test('nonsense does nothing', () => {
  for (const t of ['', '   ', '???', 'asdf qwer zxcv', '\u{1F525}\u{1F525}', 'x'.repeat(3000)]) assert.deepEqual(ask(t).actions, [], t);
});

test('beats vary, keep their shape, and survive the safety check', () => {
  for (const style of ['trap', 'drill', 'boombap', 'rnb', 'jersey', 'house', 'reggaeton', 'afro', 'phonk', 'lofi', 'westcoast', 'plugg']) {
    for (const mood of [null, 'DARK', 'HARD', 'CHILL', 'BOUNCY', 'SAD', 'HYPE', 'SIMPLE', 'BUSY']) {
      let b = compose({ style, moods: mood ? [mood] : [], key: 'A# minor', seed: 0.42 });
      assert.deepEqual(cleanAction(b), b, `${style} ${mood}`);
      assert.equal(b.patterns.length, 3);
      assert.ok(b.patterns[0].rows.find((r) => r.role === 'kick').hits.some((h) => h.step === 0), 'kick on the one');
      for (const [part, how] of [['HATS', 'LESS'], ['KICK', 'NEW'], ['BASS', 'BOUNCY'], ['SNARE', 'DROP'], ['PERC', 'MORE'], ['ALL', 'NEW'], ['ALL', 'HYPE']]) {
        b = tweak(b, part, how, 0.7);
        assert.deepEqual(cleanAction(b), b, `${style} ${mood} ${part} ${how}`);
      }
      assert.match(b.name, / v8$/);
    }
  }
  assert.notDeepEqual(compose({ seed: 0.1 }).patterns, compose({ seed: 0.9 }).patterns);
});

test('every topic the model can name has an answer', () => {
  const { vocab } = autio.net.cfg;
  assert.ok(vocab.length > 100);
  for (const k of Object.keys(ANSWERS)) assert.ok(vocab.includes(k), k);
  for (const k of Object.keys(FIXES)) assert.ok(vocab.includes(k), k);
});

test('zero is a number, the bottom is the bottom', () => {
  const knob = (text) => ask(text).actions.find((a) => a.type === 'knob');
  assert.equal(knob("set the limiter's output to zero")?.to, 0);
  assert.equal(knob('set the output on the compressor to 0')?.to, 0);
  assert.equal(knob('turn the reverb mix all the way down')?.at, 'min');
});

test('understands whose control it is', () => {
  const knob = (text) => ask(text).actions.find((a) => a.type === 'knob');
  for (const text of ["turn up the compressor's ratio", 'turn up the compressor’s ratio', "turn down Pro-Q's output"]) assert.doesNotMatch(knob(text)?.plugin ?? "'s", /['’]/, text);
});
