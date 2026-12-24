// The recording engine: arm-to-record, One Take It and Punch-In, paced to the artist.
//
// The rules from the spec, in code:
//  * The armed track is the "ok". No armed track, no recording.
//  * It starts only on a clear go (button, hotkey, pedal). It never starts the
//    next take by itself, unless the artist turned on auto-continue.
//  * Every take is kept and labeled. "Redo" flags a take; it never deletes audio.
//  * The DAW records. This engine only sends commands to the DAW adapter.

import { lineRange, nextLineIndex } from './lyrics.mjs';

export const STYLES = {
  'one-take': { name: 'One Take It', blurb: 'The whole song or section in one pass.' },
  'punch-in': { name: 'Punch-In', blurb: 'Line by line. Rolls back and drops in on the word.' },
};

export const DEFAULT_OPTIONS = {
  beatsPerBar: 4,
  preRollBars: 1,
  punchMethod: 'dropin', // 'dropin' | 'preroll'
  autoContinueSec: 0, // 0 = off: wait for the artist
  defaultLineBars: 2,
};

export class Session {
  constructor({ adapter, options = {}, saved = {}, now = () => Date.now(), timers = globalThis } = {}) {
    this.adapter = adapter;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.now = now;
    this.timers = timers;
    this.listeners = new Set();
    this.daw = { connected: false, armed: [], playing: false, recording: false, pos: 0, bar: 1, ppq: 96 };
    this.style = saved.style || 'one-take';
    this.takes = saved.takes || [];
    this.lines = saved.lines || [];
    this.selectedLine = saved.selectedLine ?? null;
    this.takeStartBar = saved.takeStartBar || 1;
    this.punch = saved.punch || { inBar: 9, outBar: 11 };
    this.job = null; // the take the DAW is recording right now
    this.reviewTakeId = null; // the take waiting for keep / redo / double
    this.autoTimer = null;
    this.autoAt = null;
    this.doubleNext = false;
    this.message = '';
    if (adapter) this.attach(adapter);
  }

  // ---- wiring ---------------------------------------------------------------

  attach(adapter) {
    this.adapter = adapter;
    adapter.on('connected', (info) => {
      this.daw = { ...this.daw, connected: true, ...info };
      this.emit();
    });
    adapter.on('disconnected', () => {
      this.daw = { ...this.daw, connected: false, armed: [] };
      if (this.job) this.finishJob({ reason: 'lost-connection' });
      this.emit();
    });
    adapter.on('state', (state) => {
      this.daw = { ...this.daw, ...state };
      if (this.job && typeof state.job === 'string' && state.job.endsWith(':rec')) this.job = { ...this.job, rolling: false };
      this.emit();
    });
    adapter.on('done', (fields) => this.finishJob(fields));
    adapter.on('error', (fields) => {
      this.message = `FL Studio script error: ${fields.message || 'unknown'}`;
      this.emit();
    });
  }

  on(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit() {
    const snap = this.snapshot();
    for (const cb of this.listeners) cb(snap);
  }

  // ---- derived state --------------------------------------------------------

  get phase() {
    if (!this.daw.connected) return 'offline';
    if (this.job) return this.job.rolling ? 'rolling' : 'recording';
    if (this.reviewTakeId) return 'review';
    return this.daw.armed.length ? 'ready' : 'no-arm';
  }

  ticksPerBar() {
    return (this.daw.ppq || 96) * this.options.beatsPerBar;
  }

  barToTicks(bar) {
    return Math.max(0, Math.round((bar - 1) * this.ticksPerBar()));
  }

  ticksToBar(ticks) {
    return Math.floor(ticks / this.ticksPerBar()) + 1;
  }

  statusText() {
    switch (this.phase) {
      case 'offline':
        return { title: 'Not connected', detail: 'Open FL Studio with the AutioEngineer script enabled.' };
      case 'no-arm':
        return { title: 'Arm a track to start', detail: 'Arm a mixer insert in FL Studio. That is the ok.' };
      case 'ready': {
        const t = this.daw.armed.map((a) => a.name).join(', ');
        return { title: 'Ready when you are', detail: `${t} armed. Say go, tap Go, or hit the hotkey.` };
      }
      case 'rolling':
        return { title: 'Pre-roll…', detail: 'Get ready. Dropping in on the line.' };
      case 'recording':
        return { title: 'Recording', detail: this.job?.label || '' };
      case 'review': {
        const take = this.takes.find((t) => t.id === this.reviewTakeId);
        const auto = this.autoAt ? ` Next take in ${Math.max(0, Math.ceil((this.autoAt - this.now()) / 1000))}s.` : '';
        return { title: 'How was that?', detail: `${take ? take.label : 'Take'}. Keep it, redo it, or stack a double.${auto}` };
      }
      default:
        return { title: '', detail: '' };
    }
  }

  snapshot() {
    return {
      phase: this.phase,
      status: this.statusText(),
      style: this.style,
      daw: { ...this.daw },
      takes: this.takes.map((t) => ({ ...t })),
      lines: this.lines,
      selectedLine: this.selectedLine,
      takeStartBar: this.takeStartBar,
      punch: { ...this.punch },
      job: this.job ? { ...this.job } : null,
      reviewTakeId: this.reviewTakeId,
      autoAt: this.autoAt,
      doubleNext: this.doubleNext,
      options: { ...this.options },
      message: this.message,
    };
  }

  saved() {
    return {
      style: this.style,
      takes: this.takes,
      lines: this.lines,
      selectedLine: this.selectedLine,
      takeStartBar: this.takeStartBar,
      punch: this.punch,
    };
  }

  // ---- setup actions --------------------------------------------------------

  setOptions(options) {
    this.options = { ...this.options, ...options };
    this.emit();
  }

  setStyle(style) {
    if (!STYLES[style] || this.job) return false;
    this.style = style;
    this.emit();
    return true;
  }

  setLines(lines) {
    this.lines = lines;
    if (this.selectedLine !== null && !lines[this.selectedLine]) this.selectedLine = null;
    this.emit();
  }

  setLineBar(index, bar) {
    const line = this.lines[index];
    if (!line || line.kind !== 'line') return;
    this.lines = this.lines.map((l, i) => (i === index ? { ...l, bar: bar ? Math.max(1, Math.round(bar)) : null } : l));
    if (this.selectedLine === index) this.selectLine(index);
    else this.emit();
  }

  // Tap a lyric line: punch that line.
  selectLine(index) {
    const range = lineRange(this.lines, index, this.options.defaultLineBars);
    this.selectedLine = index;
    if (range) this.punch = range;
    if (this.style !== 'punch-in' && !this.job) this.style = 'punch-in';
    this.emit();
  }

  setPunch(inBar, outBar) {
    const i = Math.max(1, Math.round(inBar));
    const o = Math.max(i + 1, Math.round(outBar));
    this.punch = { inBar: i, outBar: o };
    this.emit();
  }

  setTakeStartBar(bar) {
    this.takeStartBar = Math.max(1, Math.round(bar));
    this.emit();
  }

  usePlayheadForStart() {
    this.setTakeStartBar(this.ticksToBar(this.daw.pos || 0));
  }

  // ---- the session loop -----------------------------------------------------

  canGo() {
    return this.phase === 'ready' || this.phase === 'review';
  }

  // Clear go from the artist. In review, go means "keep that one and go again".
  go() {
    if (this.phase === 'review') this.mark(this.reviewTakeId, 'kept', { advance: true });
    if (this.phase !== 'ready') return false;
    return this.startTake();
  }

  // Run it back: flag the last take as a redo and record the same part again.
  redo() {
    const last = this.reviewTakeId ? this.takes.find((t) => t.id === this.reviewTakeId) : this.takes[this.takes.length - 1];
    if (this.phase === 'review') this.mark(this.reviewTakeId, 'redo');
    if (this.phase !== 'ready') return false;
    if (last) {
      if (last.style === 'punch-in') this.punch = { inBar: last.inBar, outBar: last.outBar };
      else this.takeStartBar = last.inBar;
      this.style = last.style;
      this.selectedLine = last.line ?? this.selectedLine;
    }
    return this.startTake({ redoOf: last?.id });
  }

  keep() {
    if (this.phase !== 'review') return false;
    this.mark(this.reviewTakeId, 'kept', { advance: true });
    return true;
  }

  // Stack a double: keep the take, then the next take is labeled as a double
  // of the same part. The artist arms the double track and hits go.
  double() {
    if (this.phase !== 'review') return false;
    const take = this.takes.find((t) => t.id === this.reviewTakeId);
    this.mark(this.reviewTakeId, 'kept');
    this.doubleNext = take ? take.id : true;
    this.message = 'Arm your double track in FL Studio, then hit go.';
    this.emit();
    return true;
  }

  stop() {
    this.cancelAuto();
    if (this.adapter) this.adapter.send('stop');
    if (this.job) this.finishJob({ reason: 'stopped' });
  }

  startTake(extra = {}) {
    if (!this.adapter || !this.daw.connected || !this.daw.armed.length) return false;
    this.cancelAuto();
    this.message = '';
    const n = this.takes.length + 1;
    const id = `t${n}-${this.now().toString(36)}`;
    const doubleOf = this.doubleNext && this.doubleNext !== true ? this.doubleNext : null;
    const isDouble = Boolean(this.doubleNext);
    this.doubleNext = false;
    const armed = this.daw.armed.map((a) => a.name).join(', ');
    let take;
    if (this.style === 'punch-in') {
      const { inBar, outBar } = this.punch;
      const line = this.selectedLine !== null ? this.lines[this.selectedLine] : null;
      const lineText = line && line.kind === 'line' ? ` "${shorten(line.text)}"` : '';
      take = {
        id, n, style: 'punch-in', inBar, outBar, line: this.selectedLine,
        label: `Take ${n} · ${isDouble ? 'Double · ' : ''}Punch bars ${inBar}-${outBar}${lineText}`,
      };
      this.adapter.send('punch', {
        id,
        start: this.barToTicks(inBar),
        end: this.barToTicks(outBar),
        preroll: Math.round(this.options.preRollBars * this.ticksPerBar()),
        method: this.options.punchMethod,
        marker: `AE T${n}${isDouble ? ' dbl' : ''}`,
      });
      this.job = { ...take, rolling: this.options.punchMethod === 'dropin' && this.options.preRollBars > 0 };
    } else {
      const inBar = this.takeStartBar;
      take = { id, n, style: 'one-take', inBar, outBar: null, line: null, label: `Take ${n} · ${isDouble ? 'Double · ' : ''}One take from bar ${inBar}` };
      this.adapter.send('take', { id, start: this.barToTicks(inBar), marker: `AE T${n}${isDouble ? ' dbl' : ''}` });
      this.job = { ...take, rolling: false };
    }
    this.pendingTake = { ...take, tracks: armed, double: isDouble, doubleOf, redoOf: extra.redoOf || null };
    this.emit();
    return true;
  }

  // The adapter tells us the DAW finished the take (artist stopped, punch-out reached...).
  finishJob(fields = {}) {
    if (!this.job) return;
    if (fields.id && fields.id !== this.job.id) return;
    const take = {
      ...this.pendingTake,
      status: 'new',
      endBar: fields.end ? this.ticksToBar(Number(fields.end)) : null,
      reason: fields.reason || 'stopped',
      at: this.now(),
    };
    this.job = null;
    this.pendingTake = null;
    this.takes = [...this.takes, take];
    this.reviewTakeId = take.id;
    this.scheduleAuto();
    this.emit();
  }

  mark(takeId, status, { advance = false } = {}) {
    this.cancelAuto();
    this.takes = this.takes.map((t) => (t.id === takeId ? { ...t, status } : t));
    if (takeId === this.reviewTakeId) {
      const take = this.takes.find((t) => t.id === takeId);
      this.reviewTakeId = null;
      // After keeping a punched line, move to the next line, but don't start it.
      // If the artist already set up something else, leave that alone.
      const same = take && this.style === 'punch-in' && this.punch.inBar === take.inBar && this.punch.outBar === take.outBar;
      if (advance && same && take.style === 'punch-in' && take.line !== null && take.line !== undefined) {
        const next = nextLineIndex(this.lines, take.line);
        if (next >= 0 && this.lines[next].bar) this.selectLine(next);
      }
    }
    this.emit();
  }

  // Optional: "wait N seconds, then go again". Off by default.
  scheduleAuto() {
    this.cancelAuto();
    const sec = Number(this.options.autoContinueSec) || 0;
    if (sec <= 0) return;
    this.autoAt = this.now() + sec * 1000;
    this.autoTimer = this.timers.setTimeout(() => {
      this.autoTimer = null;
      this.autoAt = null;
      if (this.phase === 'review') this.go();
    }, sec * 1000);
  }

  cancelAuto() {
    if (this.autoTimer) this.timers.clearTimeout(this.autoTimer);
    this.autoTimer = null;
    this.autoAt = null;
  }
}

function shorten(text, n = 28) {
  return text.length > n ? `${text.slice(0, n - 1)}…` : text;
}
