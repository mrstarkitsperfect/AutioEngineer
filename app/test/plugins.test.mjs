import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanPlugins, peArch, categorize, classify } from '../src/core/plugins.mjs';

function pe(machine) {
  const buf = Buffer.alloc(512);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0x80, 0x3c);
  buf.write('PE\0\0', 0x80, 'latin1');
  buf.writeUInt16LE(machine, 0x84);
  return buf;
}

function makeDisk() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-scan-'));
  const mk = (p, content) => {
    const full = path.join(root, p);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    if (content !== undefined) fs.writeFileSync(full, content);
    else fs.mkdirSync(full, { recursive: true });
  };
  mk('VST3/FabFilter/FabFilter Pro-Q 3.vst3/Contents/x86_64-win/FabFilter Pro-Q 3.vst3', 'x');
  mk('VST3/Broken.vst3'); // bundle with no Contents
  mk('VST3/Waves/CLA-76.vst3/Contents/info', 'x');
  mk('VST3/Some.vst3/Contents/Resources/helper.dll', 'x'); // must not be listed
  mk('VST2/OldVerb.dll', pe(0x14c));
  mk('VST2/Modern Delay x64.dll', pe(0x8664));
  mk('VST2/readme.dll', 'not a dll');
  mk('CLAP/Vital.clap', 'x');
  mk('AAX/ProToolsEQ.aaxplugin/Contents/x', 'x');
  const db = path.join(root, 'FLDB');
  mk('FLDB/Effects/Fruity/Fruity Limiter.nfo', 'ps_name=Fruity Limiter\n');
  mk('FLDB/Effects/VST3/FabFilter Pro-Q 3.nfo', `ps_file_name_0=${path.join(root, 'VST3/FabFilter/FabFilter Pro-Q 3.vst3')}\n`);
  mk('FLDB/Effects/VST/Gone Comp.nfo', `ps_file_name_0=${path.join(root, 'VST2/Gone Comp.dll')}\n`);
  mk('Libraries/Native Instruments/x', 'x');
  return {
    root,
    roots: {
      plugins: [
        { dir: path.join(root, 'VST3'), format: 'vst3' },
        { dir: path.join(root, 'VST2'), format: 'vst2' },
        { dir: path.join(root, 'CLAP'), format: 'clap' },
        { dir: path.join(root, 'AAX'), format: 'aax' },
        { dir: path.join(root, 'missing-folder'), format: 'vst3' },
      ],
      flDatabase: [db],
      libraries: [path.join(root, 'Libraries/Native Instruments'), path.join(root, 'Libraries/Splice')],
    },
  };
}

test('scan finds plugins, reads FL database and gives honest statuses', async () => {
  const disk = makeDisk();
  const progress = [];
  const res = await scanPlugins({ roots: disk.roots, platform: 'win32', disabled: ['vst3:cla76'], onProgress: (p) => progress.push(p) });
  const by = Object.fromEntries(res.plugins.map((p) => [p.name, p]));
  assert.ok(progress.length >= 3);
  assert.equal(res.flDatabaseFound, true);
  assert.equal(by['FabFilter Pro-Q 3'].status, 'works-basic');
  assert.equal(by['FabFilter Pro-Q 3'].seenByDaw, true);
  assert.equal(by['FabFilter Pro-Q 3'].category, 'EQ');
  assert.equal(by.Broken.status, 'not-supported');
  assert.match(by.Broken.reason, /incomplete/);
  assert.equal(by['CLA-76'].category, 'Compressor (1176 style)');
  assert.equal(by['CLA-76'].disabled, true);
  assert.equal(by.helper, undefined, 'never looks inside a bundle');
  assert.match(by.OldVerb.reason, /32-bit/);
  assert.equal(by['Modern Delay x64'].arch, 'x64');
  assert.equal(by.readme.status, 'not-supported');
  assert.equal(by.Vital.format, 'clap');
  assert.equal(by.ProToolsEQ.status, 'not-supported');
  assert.match(by.ProToolsEQ.reason, /Pro Tools/);
  assert.equal(by['Fruity Limiter'].stock, true);
  assert.equal(by['Fruity Limiter'].status, 'works-basic');
  assert.equal(by['Gone Comp'].status, 'not-supported');
  assert.match(by['Gone Comp'].reason, /file is gone/);
  assert.equal(res.counts['works-full'], 0, 'nothing claims full control before the Bridge exists');
  assert.equal(res.counts.crashed, 0);
  assert.deepEqual(res.libraries.map((l) => l.name), ['Native Instruments']);
  fs.rmSync(disk.root, { recursive: true, force: true });
});

test('PE header reading and categories', () => {
  assert.equal(peArch(pe(0x8664)), 'x64');
  assert.equal(peArch(pe(0x14c)), 'x86');
  assert.equal(peArch(Buffer.from('hello world, this is not a dll at all, nope nope nope nope nope')), null);
  assert.equal(categorize('Waves CLA-2A'), 'Compressor (LA-2A style)');
  assert.equal(categorize('Soothe2'), 'Unknown (will classify by sound later)');
  assert.equal(classify({ format: 'au' }, { platform: 'win32' }).status, 'not-supported');
});
