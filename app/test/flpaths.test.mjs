import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { flUserDataCandidates, existingFlUserData, normalizeChosen, hardwareDir } from '../src/core/flpaths.mjs';

const p = path.win32;

test('finds FL user data in OneDrive Documents (Stark\'s setup)', () => {
  const home = 'C:\\Users\\Artist';
  const candidates = flUserDataCandidates({ path: p, home, documents: 'C:\\Users\\Artist\\Documents', env: { OneDrive: 'C:\\Users\\Artist\\OneDrive' } });
  assert.deepEqual(candidates, ['C:\\Users\\Artist\\Documents\\Image-Line', 'C:\\Users\\Artist\\OneDrive\\Documents\\Image-Line']);
  const fs = { existsSync: (x) => x === 'C:\\Users\\Artist\\OneDrive\\Documents\\Image-Line\\FL Studio\\Settings' || x === 'C:\\Users\\Artist\\Documents\\Image-Line\\FL Studio\\Settings' };
  const found = existingFlUserData({ fs, path: p, candidates });
  assert.equal(found.length, 2, 'installs into both when both exist');
  assert.equal(hardwareDir(p, found[1]), 'C:\\Users\\Artist\\OneDrive\\Documents\\Image-Line\\FL Studio\\Settings\\Hardware');
});

test('a folder picked in Settings comes first, in any of the shapes FL shows', () => {
  assert.equal(normalizeChosen(p, 'D:\\Music\\Image-Line\\'), 'D:\\Music\\Image-Line');
  assert.equal(normalizeChosen(p, 'D:\\Music\\Image-Line\\FL Studio'), 'D:\\Music\\Image-Line');
  assert.equal(normalizeChosen(p, 'D:\\Music'), 'D:\\Music\\Image-Line');
  const c = flUserDataCandidates({ path: p, home: 'C:\\Users\\A', documents: 'C:\\Users\\A\\Documents', chosen: 'D:\\Music\\Image-Line' });
  assert.equal(c[0], 'D:\\Music\\Image-Line');
});
