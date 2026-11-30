import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { interpret, lastStage, parseReport, testable, testAll, applyTests, runTest } from '../src/core/plugintest.mjs';

test('a clean run is Works fully, with latency and CPU notes', () => {
  const o = interpret({ stage: 'exit', report: { ok: true, paramCount: 12, latency: 64, cpu: 0.7, name: 'X', params: [] } });
  assert.equal(o.status, 'works-full');
  assert.match(o.reason, /12 controls/);
  assert.match(o.reason, /64 samples/);
  assert.match(o.reason, /CPU/);
});

test('a dead process is Crashed in test, naming the stage', () => {
  const o = interpret({ stage: lastStage('stage:start\nstage:load\nstage:prepare\n'), report: null });
  assert.equal(o.status, 'crashed');
  assert.match(o.reason, /getting ready to play/);
});

test('a frozen plugin hints at license windows', () => {
  assert.match(interpret({ stage: 'load', timedOut: true, report: null }).reason, /license/);
});

test('load refusals and unsupported formats', () => {
  assert.equal(interpret({ stage: 'exit', report: { ok: false, stage: 'load', error: 'nope' } }).status, 'not-supported');
  assert.equal(interpret({ stage: 'exit', report: { ok: false, stage: 'find', error: 'VST2 plugin.' } }).status, 'works-basic');
  assert.equal(interpret({ stage: 'exit', report: { ok: false, stage: 'done', error: 'NaN' } }).status, 'crashed');
});

test('only hostable plugins get tested', () => {
  assert.equal(testable({ path: 'a.vst3', format: 'vst3' }), true);
  assert.equal(testable({ path: 'a.dll', format: 'vst2' }), false);
  assert.equal(testable({ path: 'a.vst3', format: 'vst3', stock: true }), false);
  assert.equal(testable({ path: 'a.component', format: 'au' }, 'darwin'), true);
  assert.equal(parseReport('no json here'), null);
  assert.deepEqual(parseReport('{"ok":true}'), { ok: true });
  // A plugin's own chatter on stdout, braces included, doesn't hide the report.
  assert.deepEqual(parseReport('Vendor init {license ok}\n{"ok":true,"name":"X"}\nbye {\n'), { ok: true, name: 'X' });
});

test('testAll uses the cache and applyTests recounts', async () => {
  const plugins = [
    { id: 'vst3:a', name: 'A', path: '/a.vst3', format: 'vst3', status: 'works-basic' },
    { id: 'vst3:b', name: 'B', path: '/b.vst3', format: 'vst3', status: 'works-basic' },
    { id: 'vst2:c', name: 'C', path: '/c.dll', format: 'vst2', status: 'works-basic' },
  ];
  let runs = 0;
  const run = async ({ file }) => { runs += 1; return file === '/a.vst3' ? { stage: 'exit', report: { ok: true, paramCount: 3, latency: 0, cpu: 0.01, params: [] } } : { stage: 'process', report: null }; };
  const stat = async () => ({ size: 10, mtimeMs: 5 });
  const first = await testAll(plugins, { loader: 'x', stat, run });
  assert.equal(runs, 2);
  const again = await testAll(plugins, { loader: 'x', stat, run, cache: first });
  assert.equal(runs, 2);
  const scan = applyTests({ plugins, counts: { 'works-full': 0, 'works-basic': 3, 'not-supported': 0, crashed: 0 } }, again);
  assert.deepEqual(scan.counts, { 'works-full': 1, 'works-basic': 1, 'not-supported': 0, crashed: 1 });
});

test('runTest kills a frozen loader', async () => {
  const spawn = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => setTimeout(() => child.emit('close', null, 'SIGKILL'), 1);
    setTimeout(() => child.stderr.emit('data', 'stage:start\nstage:load\n'), 1);
    return child;
  };
  const r = await runTest({ loader: 'x', file: 'y', timeoutMs: 20, spawn });
  assert.equal(r.timedOut, true);
  assert.equal(r.stage, 'load');
});
