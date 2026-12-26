import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulatorAdapter } from '../src/adapters/simulator.mjs';
import { Engineer } from '../src/core/engineer.mjs';
import { aim, conceptOf, findControl, goal, reading } from '../src/core/plugincontrol/knobs.mjs';
import { Rack } from '../src/core/plugincontrol/rack.mjs';

const knobs = (...names) => names.map((name, index) => ({ index, name, value: 0.5, text: '' }));

test('reads the numbers plugins show', () => {
  assert.deepEqual(reading('1.2 kHz'), { n: 1200, unit: 'hz' });
  assert.deepEqual(reading('0.5 s'), { n: 500, unit: 'ms' });
  assert.equal(reading('-inf dB').n, -200);
  assert.equal(reading('On'), null);
  assert.equal(goal(8, 'khz', ''), 8000);
  assert.equal(goal(8, '', '900 Hz'), 8000);
  assert.equal(goal(1.5, 'seconds', '0.2 s'), 1500);
});

test('finds the control people mean, whatever the maker calls it', () => {
  const name = (list, said) => findControl(list, said).control?.name;
  assert.equal(name(knobs('Dry/Wet', 'Decay Time', 'Pre Delay'), 'mix'), 'Dry/Wet');
  assert.equal(name(knobs('Dry/Wet', 'Decay Time', 'Pre Delay'), 'tail'), 'Decay Time');
  assert.equal(name(knobs('Peak Reduction', 'Gain'), 'threshold'), 'Peak Reduction');
  assert.equal(name(knobs('Band 2 Threshold', 'Band 1 Threshold', 'Threshold'), 'the threshold'), 'Threshold');
  assert.equal(name(knobs('Band 1 Frequency', 'Band 2 Frequency'), 'band 2 frequency'), 'Band 2 Frequency');
  assert.equal(name(knobs('Tune Speed', 'Humanise'), 'retune speed'), 'Tune Speed');
  assert.equal(name(knobs('Wobble', 'Mix'), 'wobble'), 'Wobble');
  assert.equal(conceptOf('wetness'), 'mix');
  assert.match(findControl(knobs('Drive', 'Mix'), 'attack').error, /It has: Drive, Mix/);
  assert.match(findControl([], 'attack').error, /doesn't share its controls/);
});

test('finds the position for a number, up, down and on curves', async () => {
  const at = async (want, fn) => (await aim(want, async (ps) => ps.map(fn))).value;
  assert.ok(Math.abs(await at(20, (v) => `${v * 400}`) - 0.05) < 0.001);
  assert.ok(Math.abs(20 * 1000 ** await at(1000, (v) => `${20 * 1000 ** v} Hz`) - 1000) < 5);
  assert.ok(Math.abs(await at(-18, (v) => `${-60 * v} dB`) - 0.3) < 0.001);
  assert.match((await aim(90, async (ps) => ps.map((v) => `${1 + 19 * v}:1`))).error, /from 1 to 20/);
  assert.match((await aim(9, async (ps) => ps.map(() => ''))).error, /doesn't show me its numbers/);
});

function studio(answers) {
  const adapter = new SimulatorAdapter();
  const session = { daw: { armed: [], tempo: 140, api: 36, connected: true, playing: false }, snapshot() { return { daw: this.daw, style: '', punch: {}, takeStartBar: 1 }; } };
  const engineer = new Engineer({ session, adapter, lyrics: null, askAi: async () => answers.shift() });
  const last = () => engineer.messages.at(-1);
  return { adapter, engineer, last, knob: (p, k) => adapter.plugs[p].knobs[k][1] };
}
const does = (...actions) => ({ actions, direct: true, reply: '' });

test('turns a plugin to the number asked for, and undoes it', async () => {
  const { engineer, last, knob } = studio([
    does({ type: 'knob', plugin: 'autotune', control: 'retune speed', to: 20 }),
    does({ type: 'knob', plugin: '', control: 'ratio', to: 4 }),
    does({ type: 'knob', plugin: 'reverb', control: 'decay', to: 1.5, unit: 'seconds' }),
    does({ type: 'knob', plugin: 'compressor', control: 'ratio', to: 99 }),
  ]);
  await engineer.tell('one');
  assert.equal(last().text, 'Auto-Tune Pro on Lead Vox: Retune Speed 40 to 20.');
  await engineer.tell('two');
  assert.match(last().text, /Fruity Compressor on Lead Vox: Ratio 3\.9:1 to 4\.0:1/);
  await engineer.tell('three');
  assert.match(last().text, /Decay 4\.1 s to 1\.5 s/);
  await engineer.undoFromLog();
  assert.equal(knob(2, 1), 0.2);
  await engineer.tell('four');
  assert.match(last().text, /only goes from 1 to 30/);
});

test('"more" of a plugin turns the control that means more', async () => {
  const { engineer, last, knob } = studio([
    does({ type: 'knob', plugin: 'compression', control: '', way: 'UP', size: 'MED' }),
    does({ type: 'knob', plugin: 'reverb', control: '', way: 'DOWN', size: 'SMALL' }),
    does({ type: 'plug', plugin: 'reverb', on: false }),
    does({ type: 'plug', plugin: 'delay', on: false }),
  ]);
  await engineer.tell('one');
  assert.ok(knob(1, 0) < 0.8, last().text);
  await engineer.tell('two');
  assert.ok(Math.abs(knob(2, 3) - 0.25) < 1e-6, last().text);
  await engineer.tell('three');
  assert.match(last().text, /Fruity Reeverb 2 on Lead Vox off/);
  await engineer.tell('four');
  assert.match(last().text, /don't see delay loaded.*Auto-Tune Pro/);
});

test('explains loaded plugins with their real settings, and others in general', async () => {
  const say = (plugin) => ({ actions: [], plugins: { do: 'explain', plugin } });
  const { engineer, last } = studio([say('the compressor'), say('de-esser'), say('zorblax'), { actions: [], plugins: { do: 'list' } }]);
  await engineer.tell('one');
  assert.match(last().text, /Fruity Compressor evens out.*Threshold \(-12\.0 dB now\)/);
  await engineer.tell('two');
  assert.match(last().text, /S and T sounds.*isn't loaded/);
  await engineer.tell('three');
  assert.match(last().text, /don't see zorblax/);
  await engineer.tell('four');
  assert.match(last().text, /Auto-Tune Pro, Fruity Compressor, Fruity Reeverb 2 on Lead Vox/);
});

test('works the same on plugins inside the Bridge', async () => {
  const params = [{ index: 0, name: 'Dry/Wet', value: 0.5, text: '50', label: '%' }];
  const rack = new Rack({
    list: async () => [],
    order: async () => { throw new Error('not FL'); },
    bridges: () => [{ id: 'b', track: 'Lead Vox', chain: [{ slot: 's1', name: 'ValhallaRoom', bypass: false }] }],
    request: async (id, o) => {
      if (o.t === 'textAt') return { ok: true, texts: o.values.map((v) => String(v * 100)) };
      if (o.t === 'setParam') Object.assign(params[0], { value: o.value, text: (o.value * 100).toFixed(0) });
      return { ok: true, params: structuredClone(params) };
    },
  });
  const { plugin } = await rack.find({ said: 'the reverb' });
  const { control } = rack.pick(plugin, await rack.controls(plugin), 'mix');
  const r = await rack.turn(plugin, control, { goal: 12 });
  assert.deepEqual([r.was, r.now], ['50 %', '12 %']);
  await r.undo();
  assert.equal(params[0].value, 0.5);
});
