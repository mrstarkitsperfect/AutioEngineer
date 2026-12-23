import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SimulatorAdapter } from '../src/adapters/simulator.mjs';
import { Engineer } from '../src/core/engineer.mjs';
import { explain, locate, whereabouts } from '../src/core/screen/look.mjs';
import { Reader } from '../src/core/screen/reader.mjs';

const line = (text, y = 0) => {
  let x = 0;
  const words = text.split(' ').map((w) => { const box = { x, y, w: w.length * 7, h: 12 }; x += w.length * 7 + 6; return { text: w, box }; });
  return { text, words, box: { x: 0, y, w: x, h: 12 } };
};

test('reads a screen for real, and finds things on it', async () => {
  const reader = new Reader(fileURLToPath(new URL('../models/reading', import.meta.url)));
  try {
    const lines = await reader.read(fs.readFileSync(new URL('./screen.png', import.meta.url)));
    assert.match(explain({ lines, fl: null }).say, /couldn't load a plugin/);
    const size = { width: 1600, height: 900 };
    assert.equal(whereabouts(locate(lines, 'options').box, size), 'top left');
    assert.equal(whereabouts(locate(lines, 'lead vox').box, size), 'bottom right');
    assert.equal(locate(lines, 'sidechain'), null);
  } finally {
    await reader.close();
  }
});

test('explains common messages, and says so when it does not know one', () => {
  const say = (t, fl = null) => explain({ lines: [line(t)], fl }).say;
  assert.match(say('VCRUNTIME140.dll was not found'), /missing a Windows part/);
  assert.match(say('Your license has expired. Please activate.'), /has to be done by you/);
  assert.match(say('Do you want to save changes to song.flp?'), /asking whether to save/);
  assert.match(say('Error 5512 in the flux box'), /don't know that one/);
  assert.match(say('Kick Snare', { window: 'Playlist - Arrangement', plugin: '', hint: 'Zoom' }), /mouse is on: Zoom.*song is laid out/);
  assert.match(explain({ lines: [], fl: null }).say, /couldn't read anything/);
});

test('prefers a button to the same word in a sentence', () => {
  const lines = [line('press the render button to render it', 10), line('Render', 300)];
  assert.equal(locate(lines, 'render').box.y, 300);
  assert.equal(locate([line('Retvne Speed')], 'retune speed').text, 'Retvne Speed');
  assert.equal(locate([line('on it')], 'ok'), null);
});

test('looks only when asked, and explains the plugin in front with its settings', async () => {
  let looks = 0;
  let ring = null;
  const answers = [{ actions: [], screen: { do: 'look' } }, { actions: [], screen: { do: 'find', what: 'mixer' } }, { actions: [], reply: 'hi' }];
  const session = { daw: { armed: [] }, snapshot() { return { daw: this.daw }; } };
  const engineer = new Engineer({
    session, adapter: new SimulatorAdapter(), lyrics: null, askAi: async () => answers.shift(),
    eyes: { look: async () => { looks += 1; return { ok: true, lines: [line('Mixer', 5)], size: { width: 100, height: 100 } }; }, point: (b) => { ring = b; } },
  });
  await engineer.tell('one');
  assert.match(engineer.messages.at(-1).text, /Fruity Compressor evens out.*Ratio \(3\.9:1 now\)/);
  await engineer.tell('two');
  assert.match(engineer.messages.at(-1).text, /"Mixer" is at the top left/);
  assert.equal(ring.y, 5);
  await engineer.tell('three');
  assert.equal(looks, 2);
});
