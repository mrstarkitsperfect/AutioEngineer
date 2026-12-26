import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, EXAMPLES } from '../src/core/commands.mjs';
import { findTrack } from '../src/core/tracks.mjs';
import { cleanAction } from '../src/core/actions.mjs';
import { makeBeat, mapRoles, roleOf, rootNote } from '../src/core/beats.mjs';

const one = (t) => {
  const r = parseCommand(t);
  assert.ok(r, `understood: ${t}`);
  assert.equal(r.length, 1, t);
  return r[0];
};

test('mixer commands', () => {
  assert.deepEqual(one('Vocal up 2 dB'), { type: 'volume', track: 'vocal', db: 2 });
  assert.deepEqual(one('turn the beat down by three db please'), { type: 'volume', track: 'beat', db: -3 });
  assert.deepEqual(one('turn down the beat 1.5 dB.'), { type: 'volume', track: 'beat', db: -1.5 });
  assert.deepEqual(one('bring my vocal up a little'), { type: 'volume', track: 'vocal', db: 1 });
  assert.deepEqual(one('Give me more of me in the headphones'), { type: 'volume', track: 'me', db: 2 });
  assert.deepEqual(one('mute the ad-libs'), { type: 'mute', track: 'ad-libs', on: true });
  assert.deepEqual(one('unsolo lead vox'), { type: 'solo', track: 'lead vox', on: false });
  assert.deepEqual(one('pan the double 40% left'), { type: 'pan', track: 'double', pan: -40 });
  assert.deepEqual(one('pan ad libs right'), { type: 'pan', track: 'ad libs', pan: 30 });
  assert.deepEqual(one('put the double back in the middle'), { type: 'pan', track: 'double', pan: 0 });
});

test('recording commands', () => {
  assert.deepEqual(one("Let's go!"), { type: 'go' });
  assert.deepEqual(one('run that back'), { type: 'redo' });
  assert.deepEqual(one('punch me in at bar nine for two bars'), { type: 'punch', inBar: 9, outBar: 11 });
  assert.deepEqual(one('punch bars 9 to 13'), { type: 'punch', inBar: 9, outBar: 13 });
  assert.deepEqual(one('one take it'), { type: 'style', style: 'one-take' });
  assert.deepEqual(one('set the pre-roll to 2 bars'), { type: 'preroll', bars: 2 });
  assert.deepEqual(parseCommand('run it back from the hook'), [{ type: 'start', section: 'hook' }, { type: 'go' }]);
});

test('several things in one sentence', () => {
  assert.deepEqual(parseCommand('mute the kick and the snare, then punch bar 5 and go').map((a) => a.type), ['mute', 'mute', 'punch', 'go']);
  assert.equal(parseCommand('go and then mute the beat'), null, 'nothing may follow a go');
});

test('half-understood sentences do nothing', () => {
  for (const t of ['', 'vocal up 2 dB and make it sparkle', 'should I go again?', 'why is my vocal muddy', 'do not mute anything weird here please now', 'make a beat that sounds like rain']) {
    assert.equal(parseCommand(t), null, t);
  }
});

test('beats by style and key, and every example works', () => {
  const b = one('make me a trap beat in F minor');
  assert.equal(b.type, 'beat');
  assert.equal(b.key, 'F minor');
  assert.equal(one('make an r and b beat').name, 'R&B');
  for (const e of EXAMPLES) assert.ok(parseCommand(e), e);
});

test('every style survives the safety check unchanged', () => {
  for (const id of ['trap', 'drill', 'boombap', 'rnb', 'jersey', 'house', 'reggaeton']) {
    const b = makeBeat(id, { key: 'A# minor' });
    assert.deepEqual(cleanAction(b), b, id);
    for (const p of b.patterns) for (const r of p.rows) assert.ok(r.hits.every((h) => h.step < 16));
  }
});

test('808 notes stay near the pitch where FL plays the sample as recorded', () => {
  assert.equal(rootNote('C'), 60);
  assert.equal(rootNote('F# minor'), 66);
  assert.equal(rootNote('Bb'), 58);
  assert.equal(rootNote('nonsense'), 60);
});

test('channel names map to parts', () => {
  assert.equal(roleOf('808 Kick'), 'kick');
  assert.equal(roleOf('808 HiHat'), 'hat');
  assert.equal(roleOf('Open Hat 3'), 'openhat');
  assert.equal(roleOf('Spinz 808'), 'bass');
  const rack = [{ index: 0, name: 'Kick', type: 0 }, { index: 1, name: 'Snare', type: 0 }, { index: 2, name: 'Hat loop', type: 4 }];
  const { map, missing } = mapRoles(rack, ['kick', 'clap', 'hat']);
  assert.equal(map.clap.name, 'Snare', 'a snare stands in for a missing clap');
  assert.deepEqual(missing, ['hat'], 'an audio clip is not playable');
});

const mixer = ['Master', 'Lead Vox', 'Vox Double', 'Ad-libs', 'Beat'].map((name, index) => ({ name, index }));
test('finding the track someone means', () => {
  const name = (said, armed) => findTrack(mixer, said, armed).track?.name;
  assert.equal(name('me'), 'Lead Vox');
  assert.equal(name('vocal'), 'Lead Vox');
  assert.equal(name('ad libs'), 'Ad-libs');
  assert.equal(name('doubles'), 'Vox Double');
  assert.equal(name('master'), 'Master');
  assert.match(findTrack(mixer, 'guitar').error, /I see: Lead Vox/);
  assert.match(findTrack([{ index: 1, name: 'Vox A' }, { index: 2, name: 'Vox B' }], 'vocal').error, /Which one/);
  assert.equal(findTrack([{ index: 5, name: 'Insert 5' }], 'my vocal'.replace('my ', ''), [{ index: 5 }]).track.index, 5);
});

test('unsafe or silly actions are dropped or clamped', () => {
  assert.equal(cleanAction({ type: 'go' }), null, 'the AI can never start a take');
  assert.equal(cleanAction({ type: 'constructor' }), null);
  assert.equal(cleanAction({ type: 'punch', inBar: 9, outBar: 9 }), null);
  assert.equal(cleanAction({ type: 'volume', track: 'Beat', db: 90 }).db, 12);
  assert.equal(cleanAction({ type: 'beat', patterns: [{ name: 'x', rows: [{ role: 'kick', hits: [{ step: 16 }] }] }] }), null);
  assert.deepEqual(cleanAction({ type: 'lyrics', section: '[Hook]', lines: ['a\nb', ' '] }), { type: 'lyrics', section: 'Hook', lines: ['a b'] });
});
