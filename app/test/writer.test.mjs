import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Sounds, lastWord } from '../src/core/writer/sound.mjs';
import { AGAIN, readRequest } from '../src/core/writer/request.mjs';
import { Writer, tidy } from '../src/core/writer/writer.mjs';
import { Pen } from '../src/core/writer/pen.mjs';
import { Engineer } from '../src/core/engineer.mjs';

const wordsFile = new URL('../models/words/words.txt', import.meta.url);
const sounds = new Sounds(fs.readFileSync(wordsFile, 'utf8'));

test('rhymes, near rhymes and syllables', () => {
  assert.ok(sounds.rhymes('money').includes('funny'));
  assert.equal(sounds.rhyme('light', 'night'), 1);
  assert.equal(sounds.rhyme('night', 'night'), 0, 'the same word is not a rhyme');
  assert.equal(sounds.rhyme('home', 'phone'), 0.6);
  assert.equal(sounds.rhyme('home', 'money'), 0);
  assert.equal(sounds.rhyme("workin'", 'working'), 0);
  assert.equal(sounds.syllables('I been up all night, counting money'), 9);
  assert.equal(lastWord('I been up all night (yeah)'), 'night');
});

test('reads what kind of writing is wanted', () => {
  const r = (t) => readRequest(t);
  assert.deepEqual(r('write me a hook about my ex'), { do: 'write', part: 'Hook', lines: 4, topic: 'my ex', style: 'sing' });
  assert.deepEqual(r('write 8 bars about hustling'), { do: 'write', part: '', lines: 8, topic: 'hustling', style: 'rap' });
  assert.deepEqual(r('what rhymes with money?'), { do: 'rhyme', word: 'money' });
  assert.equal(r('give me a 16 about my city').lines, 16);
  assert.equal(r('write a second verse').part, 'Verse 2');
  assert.equal(r('write 3 lines about rain').lines, 4, 'couplets need pairs');
  assert.equal(r("i'm stuck on the second verse").do, 'ideas');
  assert.equal(r('what should i rap about').do, 'ideas');
  assert.equal(r('fix my lyrics').do, 'rewrite');
  assert.equal(r('write a hook for the song').topic, '');
  for (const t of ['another one', 'try again', 'nah, again', 'one more']) assert.ok(AGAIN.test(t), t);
  assert.ok(!AGAIN.test('turn the beat down again and mute it'));
});

// Says what it's told to, in order, and remembers what it was asked.
const puppet = (says) => {
  const asked = [];
  return { asked, start: async () => {}, mark: async () => [], back: async () => {}, say: async (text, opts) => { asked.push({ text, ...opts }); return says.shift() ?? 'Nothing left to say in here'; } };
};

test('the partner line has to rhyme, and tired or half lines lose', async () => {
  const openers = Array(4).fill('Coffee on the counter in the morning light');
  const partners = [
    'I kept your jacket hanging by the', // stops halfway
    'Neon whispers echo down the road tonight',
    'Mama left the radio beside the door', // no rhyme
    'Drove past the window on a borrowed bike',
  ];
  const model = puppet([]);
  model.say = async (text, opts) => { model.asked.push({ text, ...opts }); return (/first line/.test(text) ? openers : partners).shift(); };
  const seen = [];
  const { lines } = await new Writer({ model, sounds }).write({ lines: 2, topic: 'my mom' }, (l) => seen.push(l));
  assert.equal(lines.length, 2);
  assert.deepEqual(seen, lines);
  assert.ok(sounds.rhyme(lastWord(lines[0]), lastWord(lines[1])) > 0);
  assert.ok(!/neon|the$/i.test(lines[1]));
  assert.match(model.asked[0].text, /about my mom/);
  assert.match(model.asked.at(-1).text, /end it on one of these words/);
});

test('if no free try rhymes, the last one is held to the rhyme list', async () => {
  const model = puppet(['Walking home alone beneath the rain', ...Array(9).fill('My sister bought a yellow bicycle')]);
  await new Writer({ model, sounds }).write({ lines: 2 }).catch(() => {});
  const last = model.asked.at(-1);
  assert.ok(last.finish.length > 5 && last.finish.every((w) => sounds.rhyme('rain', w) > 0));
  assert.equal(model.asked.at(-2).finish, null);
});

test('tidies what a model hands back', () => {
  assert.equal(tidy('1. "I kept the light on."\nand more'), 'I kept the light on');
  assert.equal(tidy('\n- Can’t sleep —'), "Can't sleep");
});

test('gets the model once, resumes a broken download, refuses a wrong file', async (t) => {
  const body = crypto.randomBytes(200000);
  const ranges = [];
  let bad = false;
  const server = http.createServer((req, res) => {
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0);
    ranges.push(from);
    res.writeHead(from ? 206 : 200);
    res.end(bad ? Buffer.alloc(body.length) : body.subarray(from));
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pen-'));
  t.after(() => { server.close(); fs.rmSync(dir, { recursive: true }); });
  const model = { name: 'm.gguf', url: `http://127.0.0.1:${server.address().port}/`, size: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex') };
  const pen = new Pen({ dir, words: wordsFile, model, spawn: () => { throw new Error('not yet'); } });
  assert.equal(pen.ready(), false);
  assert.equal((await pen.write({})).ok, false);
  bad = true;
  assert.equal((await pen.get()).ok, false);
  assert.equal(pen.ready(), false);
  bad = false;
  fs.writeFileSync(path.join(dir, 'm.gguf.part'), body.subarray(0, 50000));
  const told = [];
  assert.deepEqual(await pen.get((n) => told.push(n)), { ok: true });
  assert.equal(ranges.at(-1), 50000);
  assert.equal(told.at(-1), 100);
  assert.ok(pen.ready());
});

test('a writer process that dies gives a plain answer, and low memory never starts one', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pen-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  fs.writeFileSync(path.join(dir, 'm.gguf'), 'x');
  let started = 0;
  const spawn = () => {
    started += 1;
    const child = new EventEmitter();
    child.kill = () => {};
    child.postMessage = () => setImmediate(() => child.emit('exit'));
    return child;
  };
  const make = (free) => new Pen({ dir, words: wordsFile, model: { name: 'm.gguf' }, spawn, freeMemory: () => free });
  assert.match((await make(1e9).write({})).error, /free memory/);
  assert.equal(started, 0);
  assert.match((await make(8e9).write({})).error, /stopped/);
  assert.ok(make(8e9).rhymes('money').full.includes('honey'));
});

function desk({ ready = true, recording = false } = {}) {
  let sheet = '[Verse]\nOld line here';
  const orders = [];
  const pen = {
    ready: () => ready,
    get: async (told) => { told(50); ready = true; return { ok: true }; },
    write: async (order, onLine) => { orders.push(order); const lines = ['First line tonight', 'Second line all right']; lines.forEach(onLine); return { ok: true, lines }; },
    rhymes: () => ({ ok: true, full: ['honey'], near: [] }),
    stop() {},
  };
  const session = { snapshot: () => ({ daw: { connected: false, armed: [], recording } }), daw: { armed: [] }, stop() {}, setOptions() {} };
  const adapter = { list: async () => [], order: async () => ({}) };
  const engineer = new Engineer({ session, adapter, pen, lyrics: { get: () => sheet, set: (t) => { sheet = t; } }, askAi: async ({ text }) => ({ reply: '', actions: [], write: readRequest(text) }) });
  return { engineer, orders, sheet: () => sheet, last: () => engineer.messages.at(-1) };
}

test('a draft waits for a yes before it touches the lyric sheet, and undo takes it out', async () => {
  const d = desk();
  await d.engineer.tell('write me a hook about my ex');
  await d.engineer.side;
  assert.deepEqual(d.orders[0].sheet, ['Old line here']);
  assert.equal(d.last().planState, 'waiting');
  assert.ok(!d.sheet().includes('First line'));
  await d.engineer.tell('another one');
  await d.engineer.side;
  assert.equal(d.orders.length, 2);
  assert.equal(d.orders[1].topic, 'my ex');
  await d.engineer.tell('yes');
  assert.match(d.sheet(), /\[Hook\]\nFirst line tonight\nSecond line all right$/);
});

test('asks before the big download, then writes what was asked for', async () => {
  const d = desk({ ready: false });
  await d.engineer.tell('write me a hook about my ex');
  assert.match(d.last().text, /2\.5 GB/);
  assert.equal(d.orders.length, 0);
  await d.engineer.tell('yes');
  await d.engineer.side;
  assert.equal(d.orders.length, 1);
});

test('never writes during a take, and rhymes need no download', async () => {
  const d = desk({ recording: true });
  await d.engineer.tell('write 4 bars about rain');
  assert.match(d.last().text, /recording/);
  assert.equal(d.orders.length, 0);
  const e = desk({ ready: false });
  await e.engineer.tell('what rhymes with money');
  assert.match(e.last().text, /honey/);
});
