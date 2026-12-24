import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BridgeLink } from '../src/core/bridgelink.mjs';
import { Ears } from '../src/core/hearing/ears.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await wait(25);
  }
  throw new Error('timed out');
}

test('a fake Bridge says hello, gets an order and replies', async () => {
  const link = new BridgeLink({ port: 0 });
  const port = await link.start();
  const client = net.connect(port, '127.0.0.1');
  client.setEncoding('utf8');
  client.on('data', (d) => {
    for (const line of d.split('\n').filter(Boolean)) {
      const m = JSON.parse(line);
      client.write(`${JSON.stringify({ t: 'reply', id: 'b1', req: m.req, ok: true, to: m.t })}\n`);
      client.write(`${JSON.stringify({ t: 'chain', id: 'b1', chain: [{ slot: 's1', name: 'EQ' }] })}\n`);
    }
  });
  client.write(`${JSON.stringify({ t: 'hello', id: 'b1', track: 'Lead Vox', chain: [] })}\n`);
  await until(() => link.list().length === 1);
  assert.equal(BridgeLink.pickVocal(link.list()).track, 'Lead Vox');
  const reply = await link.request('b1', { t: 'add', path: '/x.vst3' });
  assert.equal(reply.ok, true);
  await until(() => link.list()[0].chain.length === 1);
  client.destroy();
  await until(() => link.list().length === 0);
  link.stop();
});

test('sound from a Bridge arrives as numbers', async () => {
  const link = new BridgeLink({ port: 0 });
  const got = [];
  link.onSound = (s) => got.push(s);
  const client = net.connect(await link.start(), '127.0.0.1');
  client.write(`${JSON.stringify({ t: 'hello', id: 'b1', chain: [], hears: true })}\n`);
  const pcm = Buffer.alloc(4);
  pcm.writeInt16LE(16384, 0);
  pcm.writeInt16LE(-32768, 2);
  client.write(`${JSON.stringify({ t: 'sound', id: 'b1', point: 'in', rate: 16000, channels: 1, pcm: pcm.toString('base64') })}\n`);
  await until(() => got.length);
  assert.deepEqual([...got[0].pcm], [0.5, -1]);
  assert.equal(link.list()[0].hears, true);
  client.destroy();
  link.stop();
});

// Full round trip with the real Bridge plugin, when the native build is around
// (CI builds it; locally: cmake the bridge/ folder and set AE_NATIVE_BUILD).
const native = process.env.AE_NATIVE_BUILD;
const find = (name) => {
  if (!native) return null;
  const hits = [];
  const walk = (d, depth) => {
    if (depth > 5) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.name === name) hits.push(full);
      else if (e.isDirectory() && !e.name.endsWith('.vst3')) walk(full, depth + 1);
    }
  };
  walk(native, 0);
  return hits[0] || null;
};

test('real Bridge: hosts a plugin, sets a control, removes it', { skip: !native && 'set AE_NATIVE_BUILD to run' }, async () => {
  const loader = find(process.platform === 'win32' ? 'AETestLoader.exe' : 'AETestLoader');
  const bridgeVst = find('AutioEngineer Bridge.vst3');
  const good = find('AE Test Good.vst3');
  assert.ok(loader && bridgeVst && good, 'native build is missing pieces');
  const link = new BridgeLink({ timeoutMs: 15000 });
  assert.ok(await link.start(), link.error);
  const child = spawn(loader, [bridgeVst, '--blocks', '4', '--serve', '20'], { stdio: 'ignore' });
  try {
    const [b] = await until(() => (link.list().length ? link.list() : null), 15000);
    let r = await link.request(b.id, { t: 'add', path: good });
    assert.equal(r.ok, true, r.error);
    await until(() => link.list()[0]?.chain.length === 1);
    r = await link.request(b.id, { t: 'params', slot: r.slot });
    assert.equal(r.ok, true, r.error);
    assert.equal(r.params[0].name, 'Gain');
    const slot = link.list()[0].chain[0].slot;
    assert.equal((await link.request(b.id, { t: 'setParam', slot, index: 0, value: 0.25 })).ok, true);
    assert.equal((await link.request(b.id, { t: 'params', slot })).params[0].value, 0.25);
    r = await link.request(b.id, { t: 'textAt', slot, index: 0, values: [0, 1] });
    assert.equal(r.texts.length, 2, r.error);
    assert.notEqual(r.texts[0], r.texts[1]);
    assert.equal((await link.request(b.id, { t: 'params', slot })).params[0].value, 0.25, 'reading ahead moves nothing');
    assert.equal((await link.request(b.id, { t: 'bypass', slot, on: true })).ok, true);
    await until(() => link.list()[0]?.chain[0]?.bypass === true);
    assert.equal((await link.request(b.id, { t: 'remove', slot })).ok, true);
    await until(() => link.list()[0]?.chain.length === 0);
    assert.equal((await link.request(b.id, { t: 'nonsense' })).ok, false);

    // It hears the insert (the loader plays a 1 kHz tone), and its own EQ changes the sound.
    assert.equal(b.hears, true);
    const last = {};
    link.onSound = (s) => { last[s.point] = s; };
    const level = (s) => Math.sqrt(s.pcm.reduce((n, v) => n + v * v, 0) / s.pcm.length);
    assert.equal((await link.request(b.id, { t: 'listen', point: 'in', on: true, rate: 16000 })).ok, true);
    assert.equal((await link.request(b.id, { t: 'listen', point: 'out', on: true })).ok, true);
    await wait(500);
    assert.equal(last.in.rate, 16000);
    assert.equal(last.in.channels, 1);
    assert.ok(Math.abs(level(last.in) - 0.0707) < 0.008, `in ${level(last.in)}`);
    assert.equal(last.out.channels, 2);
    const flat = level(last.out);
    r = await link.request(b.id, { t: 'eq', band: 1, db: 6 });
    assert.equal(r.ok, true, r.error);
    assert.equal(r.prev[1].db, 0);
    assert.equal(r.eq[1].db, 6);
    await wait(700);
    assert.ok(Math.abs(level(last.out) / flat - 2) < 0.15, `EQ changed it ${level(last.out) / flat} times`);
    assert.equal((await link.request(b.id, { t: 'eq', band: 7, db: 1 })).ok, false);

    // And the app can measure what it hears: the tone is at -20 dB, now 6 dB up.
    const ears = new Ears(link);
    link.onSound = (s) => ears.sound(s);
    const { ok, heard, error } = await ears.listen({ ids: [b.id], seconds: 1.5, patience: 8 });
    assert.equal(ok, true, error);
    assert.ok(Math.abs(heard[b.id].peak + 14) < 1, `peak ${heard[b.id].peak}`);
  } finally {
    child.kill();
    link.stop();
  }
});

test('real test loader: good plugin passes, crashing plugin is caught', { skip: !native && 'set AE_NATIVE_BUILD to run' }, async () => {
  const { runTest, interpret } = await import('../src/core/plugintest.mjs');
  const loader = find(process.platform === 'win32' ? 'AETestLoader.exe' : 'AETestLoader');
  const good = interpret(await runTest({ loader, file: find('AE Test Good.vst3'), extraArgs: ['--blocks', '20'] }));
  assert.equal(good.status, 'works-full', good.reason);
  const bad = interpret(await runTest({ loader, file: find('AE Test Crash.vst3') }));
  assert.equal(bad.status, 'crashed');
  assert.match(bad.reason, /getting ready to play/);
});
