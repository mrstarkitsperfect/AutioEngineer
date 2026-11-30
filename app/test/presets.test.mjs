import test from 'node:test';
import assert from 'node:assert/strict';
import { capturePreset, upsertPreset, removePreset, findPreset, presetChanged, cleanName, STARTER_PRESETS } from '../src/core/presets.mjs';

const opts = { beatsPerBar: 4, preRollBars: 2, punchMethod: 'preroll', autoContinueSec: 5, defaultLineBars: 2 };

test('capture keeps style and recording options, not song settings', () => {
  const p = capturePreset('  Hook   stacks ', 'punch-in', opts);
  assert.deepEqual(p, { name: 'Hook stacks', style: 'punch-in', options: { preRollBars: 2, punchMethod: 'preroll', autoContinueSec: 5, defaultLineBars: 2 } });
});

test('save replaces a preset with the same name, delete removes it', () => {
  let list = upsertPreset(STARTER_PRESETS, capturePreset('Verse', 'one-take', opts));
  assert.equal(list.length, 3);
  list = upsertPreset(list, capturePreset('verse', 'punch-in', opts));
  assert.equal(list.length, 3);
  assert.equal(findPreset(list, 'VERSE').style, 'punch-in');
  list = removePreset(list, 'Verse');
  assert.equal(findPreset(list, 'Verse'), null);
  assert.equal(list.length, 2);
});

test('changed is detected on style or option edits', () => {
  const p = capturePreset('A', 'punch-in', opts);
  assert.equal(presetChanged(p, 'punch-in', { ...opts }), false);
  assert.equal(presetChanged(p, 'one-take', opts), true);
  assert.equal(presetChanged(p, 'punch-in', { ...opts, preRollBars: 1 }), true);
  assert.equal(presetChanged(p, 'punch-in', { ...opts, beatsPerBar: 3 }), false);
});

test('names are trimmed and capped', () => {
  assert.equal(cleanName('x'.repeat(60)).length, 40);
  assert.equal(cleanName(null), '');
});
