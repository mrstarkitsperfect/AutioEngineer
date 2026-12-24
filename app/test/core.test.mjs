import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, toSysex, fromSysex, parseArmed, parseState } from '../src/core/protocol.mjs';
import { parseLyrics, serializeLyrics, lineRange, lineAtBar, tagSummary } from '../src/core/lyrics.mjs';
import { flSupport, normalizeMajor } from '../src/core/versions.mjs';
import { detectInstalled, versionFromPath } from '../src/core/daws.mjs';
import path from 'node:path';

test('protocol round-trips through 7-bit SysEx', () => {
  const bytes = toSysex('punch', { start: 3072, end: 3840, marker: 'AE T1|x', name: 'Café' });
  assert.deepEqual([...bytes.slice(0, 4)], [0xf0, 0x7d, 0x41, 0x45]);
  assert.equal(bytes[bytes.length - 1], 0xf7);
  assert.ok([...bytes.slice(1, -1)].every((b) => b < 0x80));
  const msg = fromSysex(bytes);
  assert.equal(msg.type, 'punch');
  assert.equal(msg.fields.start, '3072');
  assert.equal(msg.fields.marker, 'AE T1 x');
  assert.equal(msg.fields.name, 'Caf?');
  assert.equal(fromSysex([0xf0, 0x43, 0x00, 0xf7]), null);
});

test('protocol matches the Python script format', () => {
  // Same string the Python encode() produces for these fields (keys sorted).
  assert.equal(encode('state', { recording: 0, playing: 1, armed: '3:Lead Vox' }), 'state|armed=3:Lead Vox|playing=1|recording=0');
  assert.deepEqual(decode('hello|major=26|ppq=96'), { type: 'hello', fields: { major: '26', ppq: '96' } });
});

test('armed list and state parsing', () => {
  assert.deepEqual(parseArmed('3:Lead Vox;5:Dbl'), [{ index: 3, name: 'Lead Vox' }, { index: 5, name: 'Dbl' }]);
  assert.deepEqual(parseArmed(''), []);
  const s = parseState({ playing: '1', recording: '0', armed: '3:Lead', tempo: '140.0', pos: '384', bar: '2' });
  assert.equal(s.playing, true);
  assert.equal(s.recording, false);
  assert.equal(s.tempo, 140);
  const pos = parseState({ pos: '768', bar: '3' }, s);
  assert.equal(pos.playing, true, 'position updates keep the rest of the state');
  assert.equal(pos.bar, 3);
});

test('lyrics: sections, bars and ad-lib / double tags', () => {
  const lines = parseLyrics('[Verse 1]\n@9 Up all night (adlib)\nSay it twice [double]\n\n[Hook]\n@17 This the hook (ad-lib) [Double]');
  assert.equal(lines[0].kind, 'section');
  assert.deepEqual(lines[1], { kind: 'line', text: 'Up all night', bar: 9, tags: ['adlib'], section: 'Verse 1' });
  assert.deepEqual(lines[2].tags, ['double']);
  assert.deepEqual(lines[4].tags, ['adlib', 'double']);
  assert.deepEqual(tagSummary(lines), { adlib: 2, double: 2, harmony: 0 });
  assert.equal(parseLyrics(serializeLyrics(lines)).length, lines.length);
  assert.deepEqual(parseLyrics(serializeLyrics(lines)), lines);
});

test('lyrics: punch range and follow mode', () => {
  const lines = parseLyrics('@9 one\ntwo\n@13 three\n@15 four');
  assert.deepEqual(lineRange(lines, 0), { inBar: 9, outBar: 13 });
  assert.equal(lineRange(lines, 1), null, 'no bar yet');
  assert.deepEqual(lineRange(lines, 3, 2), { inBar: 15, outBar: 17 });
  assert.equal(lineAtBar(lines, 10), 0);
  assert.equal(lineAtBar(lines, 14), 2);
  assert.equal(lineAtBar(lines, 3), -1);
});

test('FL Studio version support: last 3 versions', () => {
  assert.equal(flSupport(26).status, 'supported');
  assert.equal(flSupport(25).label, 'FL Studio 2025');
  assert.equal(flSupport(24).status, 'supported');
  assert.equal(flSupport(21).status, 'older');
  assert.equal(flSupport(27).status, 'newer');
  assert.equal(normalizeMajor(2026), 26);
  assert.equal(flSupport(0).status, 'unknown');
});

test('DAW detection reads install folders', () => {
  const disk = {
    'C:/Program Files/Image-Line': ['FL Studio 2025', 'FL Studio 2026', 'Shared'],
    'C:/ProgramData/Ableton': ['Live 12 Suite'],
  };
  const fakeFs = {
    readdirSync: (d) => {
      if (!disk[d]) throw new Error('ENOENT');
      return disk[d];
    },
    existsSync: (p) => p === 'C:/Program Files/REAPER (x64)',
  };
  const found = detectInstalled({ fs: fakeFs, path: path.posix, platform: 'win32' });
  const fl = found.find((d) => d.id === 'fl');
  assert.deepEqual(fl.versions, ['2025', '2026']);
  assert.ok(found.find((d) => d.id === 'ableton'));
  assert.ok(found.find((d) => d.id === 'reaper'));
  assert.equal(found.find((d) => d.id === 'cubase'), undefined);
  assert.equal(versionFromPath('fl', 'C:/Program Files/Image-Line/FL Studio 21'), '21');
});

test('the Bridge version the app expects is the one it ships', async () => {
  const { readFileSync } = await import('node:fs');
  const { BRIDGE_VERSION } = await import('../src/core/versions.mjs');
  const { SCRIPT_VERSION } = await import('../src/adapters/flstudio.mjs');
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('../../bridge/CMakeLists.txt'), new RegExp(`VERSION ${BRIDGE_VERSION.replaceAll('.', '\\.')} `));
  assert.ok(read('../../fl-script/AutioEngineer/device_AutioEngineer.py').includes(`SCRIPT_VERSION = "${SCRIPT_VERSION}"`));
});
