// Sandbox test-load: run AETestLoader (bridge/src/testloader) once per plugin, each in
// its own process, and turn what happened into a status. A plugin that crashes or
// freezes only takes down its own test process.

import { spawn as nodeSpawn } from 'node:child_process';

export const TEST_TIMEOUT_MS = 30000;

// Which plugins the Bridge can host, and so which are worth test-loading.
export function testable(p, platform = process.platform) {
  if (!p?.path || p.missing || p.problem || p.stock || p.arch === 'x86') return false;
  if (p.format === 'vst3') return true;
  return p.format === 'au' && platform === 'darwin';
}

export function cacheKey(p, stat) {
  return `${p.path}|${stat?.size ?? ''}|${stat?.mtimeMs ? Math.round(stat.mtimeMs) : ''}`;
}

const STAGE_WORDS = {
  start: 'starting up',
  describe: 'being read',
  load: 'loading',
  layout: 'setting up its inputs and outputs',
  prepare: 'getting ready to play',
  process: 'processing audio',
  serve: 'running',
  state: 'saving its settings',
  release: 'stopping',
  unload: 'unloading',
};

// Run the loader on one plugin. Resolves with { code, signal, timedOut, stage, report, stderr }.
export function runTest({ loader, file, timeoutMs = TEST_TIMEOUT_MS, spawn = nodeSpawn, extraArgs = [] }) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let child;
    try {
      child = spawn(loader, [file, ...extraArgs], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ code: null, signal: null, timedOut: false, stage: 'start', report: null, stderr: String(err?.message || err) });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout?.on('data', (d) => { stdout += d; });
    child.stderr?.on('data', (d) => { stderr += d; });
    child.on('error', (err) => { stderr += `\n${err.message}`; });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, timedOut, stage: lastStage(stderr), report: parseReport(stdout), stderr: stderr.slice(-2000) });
    });
  });
}

export function lastStage(stderr) {
  const stages = [...String(stderr).matchAll(/^stage:(\w+)/gm)].map((m) => m[1]);
  return stages.at(-1) || 'start';
}

export function parseReport(stdout) {
  // The loader prints its report as one JSON line. Plugins can print their own text to
  // stdout too (some print braces), so read lines from the end and take the last report.
  const lines = String(stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const start = line.indexOf('{');
    if (start < 0) continue;
    try {
      const parsed = JSON.parse(line.slice(start));
      if (parsed && typeof parsed === 'object' && 'ok' in parsed) return parsed;
    } catch {
      // not the report; keep looking
    }
  }
  return null;
}

// Turn a test run into a status for the Plugins tab.
export function interpret(run) {
  const r = run.report;
  const when = STAGE_WORDS[run.stage] || run.stage;
  if (run.timedOut) {
    return { status: 'crashed', reason: `Froze while ${when} in the sandbox test. It may be waiting on a license or sign-in window: open it once in FL, then test again.` };
  }
  if (r?.ok) {
    const bits = [`Loaded and ran audio in a sandbox test. The Bridge can host it and set its ${r.paramCount} control${r.paramCount === 1 ? '' : 's'}.`];
    if (r.latency > 0) bits.push(`Adds ${r.latency} samples of latency.`);
    if (r.cpu > 0.5) bits.push('Heavy on CPU: better for mixing than for monitoring while recording.');
    return { status: 'works-full', reason: bits.join(' '), test: summarize(r) };
  }
  if (r && r.ok === false) {
    if (r.stage === 'find' || r.stage === 'describe') return { status: 'works-basic', reason: `${r.error} It still works inside FL Studio.` };
    if (r.stage === 'done') return { status: 'crashed', reason: r.error, test: summarize(r) };
    return { status: 'not-supported', reason: `Wouldn't load outside FL: ${r.error}` };
  }
  // No report: the process died.
  return { status: 'crashed', reason: `Crashed while ${when} in the sandbox test, so the Bridge won't load it. It may still work inside FL Studio.` };
}

function summarize(r) {
  return {
    name: r.name, vendor: r.vendor, version: r.version, uid: r.uid, latency: r.latency, paramCount: r.paramCount,
    hasEditor: r.hasEditor, isInstrument: r.isInstrument, stereo: r.stereo, cpu: r.cpu, loadMs: r.loadMs,
    params: (r.params || []).slice(0, 64).map((p) => ({ index: p.index, name: p.name })),
  };
}

// Test many plugins, a few at a time. results: Map key -> outcome (also reused as the cache).
export async function testAll(plugins, { loader, stat, cache = {}, concurrency = 2, onProgress = () => {}, run = runTest, timeoutMs, force = false }) {
  const todo = plugins.filter((p) => testable(p));
  const out = {};
  let done = 0;
  let next = 0;
  async function worker() {
    while (next < todo.length) {
      const p = todo[next++];
      const st = await stat(p.path).catch(() => null);
      const key = cacheKey(p, st);
      let outcome = !force ? cache[key] : null;
      if (!outcome) {
        onProgress({ step: done, steps: todo.length, label: `Testing ${p.name}` });
        outcome = { ...interpret(await run({ loader, file: p.path, timeoutMs })), testedAt: new Date().toISOString() };
      }
      out[key] = outcome;
      out[p.id] = outcome;
      done += 1;
      onProgress({ step: done, steps: todo.length, label: `Tested ${p.name}` });
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
  return out;
}

// Put test outcomes onto a scan result and recount.
export function applyTests(scan, outcomes) {
  if (!scan) return scan;
  const plugins = scan.plugins.map((p) => {
    const o = outcomes[p.id];
    return o ? { ...p, status: o.status, reason: o.reason, test: o.test || null, testedAt: o.testedAt } : p;
  });
  const counts = {};
  for (const s of Object.keys(scan.counts || {})) counts[s] = 0;
  for (const p of plugins) counts[p.status] = (counts[p.status] || 0) + 1;
  return { ...scan, plugins, counts, testedAt: new Date().toISOString() };
}
