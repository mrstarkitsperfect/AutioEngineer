import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { broken, diagnose, peImports } from '../src/core/pluginfix.mjs';

// A tiny Windows program file that asks for these shared parts.
function pe(imports, machine = 0x8664) {
  const b = Buffer.alloc(8192);
  b.write('MZ'); b.writeUInt32LE(0x80, 0x3c); b.write('PE\0\0', 0x80, 'latin1');
  b.writeUInt16LE(machine, 0x84); b.writeUInt16LE(1, 0x86); b.writeUInt16LE(240, 0x94);
  const plus = machine !== 0x14c;
  b.writeUInt16LE(plus ? 0x20b : 0x10b, 0x98);
  b.writeUInt32LE(0x1000, 0x98 + (plus ? 112 : 96) + 8);
  const sec = 0x98 + 240;
  b.writeUInt32LE(0x1000, sec + 8); b.writeUInt32LE(0x1000, sec + 12); b.writeUInt32LE(0x1000, sec + 16); b.writeUInt32LE(0x400, sec + 20);
  let text = 0x400 + 0x400;
  imports.forEach((name, i) => {
    b.writeUInt32LE(text - 0x400 + 0x1000, 0x400 + i * 20 + 12);
    b.write(`${name}\0`, text, 'latin1');
    text += name.length + 1;
  });
  return b;
}

function computer() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-fix-'));
  const at = (...p) => path.join(root, ...p);
  for (const d of ['VST3', 'CLAP', 'Downloads', 'System32']) fs.mkdirSync(at(d));
  fs.writeFileSync(at('System32', 'KERNEL32.dll'), '');
  const put = (rel, data) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), data); return at(rel); };
  const look = (name, plugins, more = {}) => diagnose({
    name, scan: { plugins, flDatabaseFound: true }, places: { vst3: at('VST3'), clap: at('CLAP'), stray: [at('Downloads')] }, system: { x64: [at('System32')], x86: [] }, ...more,
  });
  return { at, put, look };
}
const plugin = (name, file, more = {}) => ({ id: `vst3:${name}`, name, format: 'vst3', path: file, status: 'works-basic', reason: '', category: 'Reverb', seenByDaw: true, ...more });

test('reads which Windows parts a plugin needs', () => {
  assert.deepEqual(peImports(pe(['KERNEL32.dll', 'VCRUNTIME140.dll'])), ['KERNEL32.dll', 'VCRUNTIME140.dll']);
  assert.deepEqual(peImports(pe(['MSVCP120.dll'], 0x14c)), ['MSVCP120.dll']);
  assert.deepEqual(peImports(Buffer.from('hello')), []);
  const real = new URL('../node_modules/electron-winstaller/vendor/7z-x64.dll', import.meta.url);
  if (fs.existsSync(real)) assert.ok(peImports(fs.readFileSync(real)).some((d) => /kernel32/i.test(d)));
});

test('missing Windows runtime: named, with Microsoft\'s own download', async () => {
  const c = computer();
  const file = c.put('VST3/Big Verb.vst3/Contents/x86_64-win/Big Verb.vst3', pe(['KERNEL32.dll', 'api-ms-win-crt-heap-l1-1-0.dll', 'VCRUNTIME140_1.dll']));
  const r = await c.look('big verb', [plugin('Big Verb', c.at('VST3/Big Verb.vst3'))]);
  assert.match(r.say, /needs Microsoft Visual C\+\+ \(2015 and newer\)/);
  assert.deepEqual(r.fixes.map((f) => f.url), ['https://aka.ms/vc14/vc_redist.x64.exe']);
  fs.writeFileSync(path.join(path.dirname(file), 'VCRUNTIME140_1.dll'), '');
  assert.match((await c.look('big verb', [plugin('Big Verb', c.at('VST3/Big Verb.vst3'))])).say, /right place, whole, 64-bit/);
});

test('wrong folder: offers the copy', async () => {
  const c = computer();
  const from = c.put('Downloads/stuff/Big Verb.vst3', pe([]));
  const r = await c.look('big verb', []);
  assert.match(r.say, /where FL doesn't look/);
  assert.equal(r.fixes[0].kind, 'copy');
  assert.equal(r.fixes[0].from, from);
  assert.equal(r.fixes[0].to, c.at('VST3', 'Big Verb.vst3'));
});

test('never installed, gone, damaged, 32-bit, Mac-only and not scanned by FL', async () => {
  const c = computer();
  c.put('Downloads/BigVerb_Installer.exe', 'x');
  assert.match((await c.look('big verb', [])).say, /never installed.*run it/);
  assert.match((await c.look('nothing here', [])).say, /can't find/);
  assert.match((await c.look('Old Verb', [plugin('Old Verb', c.at('gone.vst3'), { missing: true })])).say, /file is gone/);
  assert.match((await c.look('a verb', [plugin('A Verb', c.put('VST3/a.vst3', ''))])).say, /damaged or empty/);
  assert.match((await c.look('b verb', [plugin('B Verb', c.put('VST3/b.vst3', pe([], 0x14c)))])).say, /32-bit/);
  c.put('VST3/Mac.vst3/Contents/MacOS/Mac', 'x');
  assert.match((await c.look('mac verb', [plugin('Mac Verb', c.at('VST3/Mac.vst3'))])).say, /may be the Mac version/);
  const r = await c.look('c verb', [plugin('C Verb', c.put('VST3/c.vst3', pe([])), { seenByDaw: false })], { tools: { manager: 'pm.exe' } });
  assert.match(r.say, /FL hasn't picked up/);
  assert.equal(r.fixes[0].kind, 'run');
});

test('crashes: says it is the maker\'s to fix, and what works meanwhile', async () => {
  const c = computer();
  const bad = plugin('Crashy', c.put('VST3/crashy.vst3', pe([])), { status: 'crashed', reason: 'Crashed while loading in the sandbox test.', category: 'Reverb' });
  const vst2 = plugin('Crashy', c.put('VST3/crashy.dll', pe([])), { id: 'vst2:crashy', format: 'vst2', status: 'works-full' });
  assert.match((await c.look('crashy', [bad, vst2])).say, /inside the plugin.*newest version.*VST2 version of Crashy passed/);
  const locked = { ...bad, reason: 'Froze while loading. It may be waiting on a license or sign-in window.' };
  assert.match((await c.look('crashy', [locked])).say, /finish signing in or activating/);
  assert.match(broken({ plugins: [bad, plugin('Gone', 'x', { missing: true })] }), /Crashed or froze in my test: Crashy\. Listed in FL but the file is gone: Gone\./);
  assert.match(broken({ plugins: [] }), /None/);
});
