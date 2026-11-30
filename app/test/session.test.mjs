import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../src/core/session.mjs';
import { parseLyrics } from '../src/core/lyrics.mjs';
import { Emitter } from '../src/adapters/emitter.mjs';

class FakeAdapter extends Emitter {
  constructor() {
    super();
    this.sent = [];
  }
  send(type, fields = {}) {
    this.sent.push({ type, ...fields });
    return true;
  }
}

function fakeTimers() {
  const t = { queue: [], setTimeout: (fn, ms) => { t.queue.push({ fn, ms }); return t.queue.length; }, clearTimeout: (id) => { if (t.queue[id - 1]) t.queue[id - 1].fn = null; } };
  t.flush = () => t.queue.splice(0).forEach((q) => q.fn && q.fn());
  return t;
}

function setup(options = {}, saved = {}) {
  const adapter = new FakeAdapter();
  const timers = fakeTimers();
  let clock = 1000;
  const session = new Session({ adapter, options, saved, timers, now: () => clock++ });
  adapter.emit('connected', { ppq: 96, major: 26 });
  return { adapter, session, timers };
}

const arm = (adapter, armed = [{ index: 3, name: 'Lead Vox' }]) => adapter.emit('state', { armed });

test('the armed track is the ok', () => {
  const { adapter, session } = setup();
  assert.equal(session.phase, 'no-arm');
  assert.equal(session.go(), false, 'no go without an armed track');
  assert.equal(adapter.sent.length, 0);
  arm(adapter);
  assert.equal(session.phase, 'ready');
  assert.equal(session.statusText().title, 'Ready when you are');
});

test('offline until the DAW says hello', () => {
  const session = new Session({ adapter: new FakeAdapter() });
  assert.equal(session.phase, 'offline');
});

test('One Take It: records from the start bar and waits for the artist after', () => {
  const { adapter, session, timers } = setup();
  arm(adapter);
  session.setTakeStartBar(5);
  assert.equal(session.go(), true);
  assert.equal(session.phase, 'recording');
  const cmd = adapter.sent[0];
  assert.equal(cmd.type, 'take');
  assert.equal(cmd.start, 4 * 4 * 96, 'bar 5 in 4/4 at 96 PPQ');
  assert.equal(cmd.marker, 'AE T1');
  adapter.emit('done', { id: cmd.id, reason: 'stopped', end: String(9 * 384) });
  assert.equal(session.phase, 'review');
  assert.equal(session.takes.length, 1);
  assert.equal(session.takes[0].status, 'new');
  assert.equal(session.takes[0].endBar, 10);
  timers.flush();
  assert.equal(adapter.sent.length, 1, 'never starts the next take by itself');
  assert.equal(session.go(), true, 'go in review keeps the take and goes again');
  assert.equal(session.takes[0].status, 'kept');
  assert.equal(adapter.sent[1].type, 'take');
});

test('Punch-In: tap a lyric line, roll back, drop in, come back to ready', () => {
  const { adapter, session } = setup({ preRollBars: 2 }, { lines: parseLyrics('@9 line one\n@11 line two\n@13 line three') });
  arm(adapter);
  session.selectLine(1);
  assert.equal(session.style, 'punch-in');
  assert.deepEqual(session.punch, { inBar: 11, outBar: 13 });
  session.go();
  const cmd = adapter.sent[0];
  assert.equal(cmd.type, 'punch');
  assert.equal(cmd.start, 10 * 384);
  assert.equal(cmd.end, 12 * 384);
  assert.equal(cmd.preroll, 2 * 384);
  assert.equal(cmd.method, 'dropin');
  assert.equal(session.phase, 'rolling');
  adapter.emit('state', { job: 'punch:rec' });
  assert.equal(session.phase, 'recording');
  adapter.emit('done', { id: cmd.id, reason: 'end' });
  assert.equal(session.phase, 'review');
  assert.match(session.takes[0].label, /Punch bars 11-13 "line two"/);
  session.keep();
  assert.equal(session.phase, 'ready');
  assert.equal(session.selectedLine, 2, 'moves to the next line');
  assert.deepEqual(session.punch, { inBar: 13, outBar: 15 });
  assert.equal(adapter.sent.length, 1, 'but does not start it');
});

test('Redo flags the take, keeps it, and runs the same part again', () => {
  const { adapter, session } = setup({}, { lines: parseLyrics('@9 a\n@11 b') });
  arm(adapter);
  session.selectLine(0);
  session.go();
  adapter.emit('done', { id: adapter.sent[0].id });
  session.selectLine(1); // even if the artist looked at another line...
  session.redo();
  assert.equal(session.takes[0].status, 'redo');
  assert.equal(session.takes.length, 1, 'redo never deletes a take');
  const again = adapter.sent[1];
  assert.equal(again.type, 'punch');
  assert.equal(again.start, 8 * 384, '...redo punches the same bars again');
});

test('Double: keeps the take and labels the next one as a double', () => {
  const { adapter, session } = setup();
  arm(adapter);
  session.go();
  adapter.emit('done', { id: adapter.sent[0].id });
  session.double();
  assert.equal(session.phase, 'ready');
  assert.match(session.message, /Arm your double track/);
  arm(adapter, [{ index: 4, name: 'Double' }]);
  session.go();
  assert.equal(adapter.sent[1].marker, 'AE T2 dbl');
  adapter.emit('done', { id: adapter.sent[1].id });
  assert.equal(session.takes[1].double, true);
  assert.equal(session.takes[1].doubleOf, session.takes[0].id);
  assert.equal(session.takes[1].tracks, 'Double');
});

test('Auto-continue is off by default and works when set', () => {
  const { adapter, session, timers } = setup({ autoContinueSec: 5 });
  arm(adapter);
  session.go();
  adapter.emit('done', { id: adapter.sent[0].id });
  assert.ok(session.autoAt);
  assert.equal(timers.queue[0].ms, 5000);
  timers.flush();
  assert.equal(adapter.sent.length, 2, 'went again after the delay');
  assert.equal(session.takes[0].status, 'kept');
});

test('Any action cancels auto-continue', () => {
  const { adapter, session, timers } = setup({ autoContinueSec: 5 });
  arm(adapter);
  session.go();
  adapter.emit('done', { id: adapter.sent[0].id });
  session.keep();
  timers.flush();
  assert.equal(adapter.sent.length, 1);
});

test('Stop sends stop and lands in review; style cannot change mid-take', () => {
  const { adapter, session } = setup();
  arm(adapter);
  session.go();
  assert.equal(session.setStyle('punch-in'), false);
  session.stop();
  assert.equal(adapter.sent[1].type, 'stop');
  assert.equal(session.phase, 'review');
});

test('Losing the DAW mid-take still keeps the take', () => {
  const { adapter, session } = setup();
  arm(adapter);
  session.go();
  adapter.emit('disconnected');
  assert.equal(session.takes.length, 1);
  assert.equal(session.takes[0].reason, 'lost-connection');
  assert.equal(session.phase, 'offline');
});

test('Ignores a done message for some other take', () => {
  const { adapter, session } = setup();
  arm(adapter);
  session.go();
  adapter.emit('done', { id: 'someone-else' });
  assert.equal(session.phase, 'recording');
});
