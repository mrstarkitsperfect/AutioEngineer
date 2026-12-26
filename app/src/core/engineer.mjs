// The Engineer: takes what the artist typed, turns it into moves, carries them out in the
// DAW, and keeps a log where every move can be undone.
//
//  * Set phrases ("vocal up 2 dB", "go") are matched word for word and run right away.
//  * Everything else goes to Autio, our own AI (autio/). What the artist plainly asked for
//    runs right away; what Autio suggests waits for "Do it".
//  * Autio can't start, stop or keep a take. Only the artist's own words or buttons can.

import { oldBridge } from './versions.mjs';
import { parseLyrics } from './lyrics.mjs';
import { AGAIN } from './writer/request.mjs';
import { cleanAction, describeAction, dbText, panText, widthText, EQ_BANDS } from './actions.mjs';
import { mapRoles, ROLES } from './beats.mjs';
import { parseCommand, EXAMPLES } from './commands.mjs';
import { balance, judge, levels } from './hearing/opinion.mjs';
import { worst } from './hearing/measure.mjs';
import { nudge, goal } from './plugincontrol/knobs.mjs';
import { Rack, describeKind } from './plugincontrol/rack.mjs';
import { explain, locate, whereabouts } from './screen/look.mjs';
import { findTrack } from './tracks.mjs';

const CONTROL = new Set(['go', 'stop', 'redo', 'keep', 'double', 'undo', 'playbeat']);
const KEEP_MESSAGES = 60;
const EQ_API = 35; // FL scripting version that can turn the mixer EQ (EQ_API in the FL script)
const MIXER_MOVES = new Set(['volume', 'pan', 'mute', 'solo', 'eq', 'width', 'knob']);
const AI_CONTROLS = new Set(['undo', 'playbeat']); // the only buttons Autio may press
const VOCAL_TRACK = /vox|vocal|voice|\blead\b|\bmic\b|ad.?lib|double|dbl|harmon|\bbg/i;
const EQ_LIMIT = 18; // what the Bridge's EQ goes to, in dB
const BUILD_UP = { low: [80, 250], mid: [200, 600], high: [2000, 9000] }; // where to look for the spot a cut should hit
const YES = /^(yes|yeah|yep|yup|yes please|do it|do that|go ahead|sure|ok do it|okay do it|bet)[.! ]*$/i;
const NO = /^(no|nah|nope|no thanks|skip it|don't|dont)[.! ]*$/i;

const SECTION_ALIASES = { chorus: 'hook', prechorus: 'prehook' };
const sectionKey = (s) => {
  const k = String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return SECTION_ALIASES[k] || k;
};

export class Engineer {
  // ears: { bridges(): [{ id, track, eq, hears }], request(id, order), listen({ ids, seconds, patience }) }
  // fixer: { diagnose(name), broken(), fix(id), unfix(id) }
  // eyes: { look(): { ok, lines, size, error }, point(box) }   looks only when asked to
  // pen: { ready(), get(onProgress), write(order, onLine), rhymes(word), stop() }   all answer { ok, error }
  // lyrics: { get(): text, set(text) }   askAi: async ({ text, context, recent, beat }) => { reply, actions, direct, control }
  constructor({ session, adapter, lyrics, askAi = null, ears = null, fixer = null, eyes = null, pen = null, setPreRoll = null, onChange = () => {} }) {
    this.session = session;
    this.adapter = adapter;
    this.lyrics = lyrics;
    this.askAi = askAi;
    this.ears = ears;
    this.fixer = fixer;
    this.eyes = eyes;
    this.pen = pen;
    this.wanted = null; // the last thing asked of the lyric writer
    this.writing = false;
    this.setPreRoll = setPreRoll || ((bars) => session.setOptions({ preRollBars: bars }));
    this.onChange = onChange;
    this.rack = new Rack({ list: (n) => adapter.list(n), order: (t, f) => adapter.order(t, f), bridges: () => ears?.bridges() || [], request: ears && ((id, o) => ears.request(id, o)) });
    this.messages = []; // { id, from: 'me' | 'ae', text, plan?: [{ action, text }], planState?, bad? }
    this.log = []; // { id, text, state: 'done' | 'undone', undo }
    this.busy = false;
    this.lastPattern = null;
    this.recent = []; // the last mixer moves made or suggested, for "a bit more"
    this.beat = null; // the last beat written, for "more hats"
    this.n = 0;
  }

  snapshot() {
    return {
      busy: this.busy,
      lastPattern: this.lastPattern,
      messages: this.messages.map(({ id, from, text, plan, planState, bad }) => ({ id, from, text, planState, bad, plan: plan?.map((p) => ({ text: p.text, lines: p.action.lines || [] })) })),
      log: this.log.map(({ id, text, state }) => ({ id, text, state })),
    };
  }

  say(from, text, extra = {}) {
    this.n += 1;
    const msg = { id: `m${this.n}`, from, text, ...extra };
    this.messages = [...this.messages, msg].slice(-KEEP_MESSAGES);
    this.onChange();
    return msg;
  }

  async exclusive(work) {
    if (this.busy) return false;
    this.busy = true;
    this.onChange();
    try {
      await work();
    } catch (err) {
      this.say('ae', err.message || String(err), { bad: true });
    } finally {
      this.busy = false;
      this.onChange();
    }
    return true;
  }

  // ---- what the artist typed --------------------------------------------------

  async tell(input) {
    const text = String(input || '').trim();
    if (!text) return false;
    const actions = parseCommand(text);
    // Stop must always work, even while the AI is thinking.
    if (actions?.length === 1 && actions[0].type === 'stop') {
      this.say('me', text);
      this.session.stop();
      if (this.writing) this.pen.stop();
      this.say('ae', 'Stopped.');
      return true;
    }
    if (this.busy) return false;
    const waiting = this.messages[this.messages.length - 1];
    this.say('me', text);
    if (waiting?.planState === 'waiting') {
      if (YES.test(text)) return this.approve(waiting.id);
      if (NO.test(text)) {
        this.dismiss(waiting.id);
        this.say('ae', 'Okay, leaving it.');
        return true;
      }
    }
    if (this.wanted?.do === 'write' && waiting?.lyrics && AGAIN.test(text)) {
      this.dismiss(waiting.id);
      return this.exclusive(() => this.compose(this.wanted));
    }
    return this.exclusive(async () => {
      if (actions && (!this.askAi || await this.knowsTracks(actions))) {
        await this.run(actions);
        return;
      }
      if (!this.askAi) {
        this.say('ae', `I didn't catch that one. Try something like: ${EXAMPLES.map((e) => `"${e}"`).join(', ')}.`);
        return;
      }
      const answer = await this.askAi({ text, context: await this.context(), recent: this.recent, beat: this.beat });
      const moves = (answer.actions || []).map(cleanAction).filter(Boolean);
      if (!moves.length && AI_CONTROLS.has(answer.control)) {
        await this.run([{ type: answer.control }]);
        return;
      }
      if (moves.length && answer.direct) {
        await this.run(moves, answer.reply);
        return;
      }
      if (!moves.length && answer.listen) {
        await this.listen(answer.listen);
        return;
      }
      if (!moves.length && answer.plugins) {
        if (answer.plugins.do === 'fix') await this.troubleshoot(answer.plugins.plugin);
        else this.say('ae', await this.aboutPlugins(answer.plugins));
        return;
      }
      if (!moves.length && answer.write) {
        await this.compose(answer.write);
        return;
      }
      if (!moves.length && answer.screen) {
        await this.lookAt(answer.screen);
        return;
      }
      if (!answer.direct) await this.aim(moves);
      this.remember(moves);
      const plan = moves.map((action) => ({ action, text: describeAction(action) }));
      this.say('ae', answer.reply || 'Here is the plan.', plan.length ? { plan, planState: 'waiting' } : {});
    });
  }

  // "turn the beat way down" can read as a track called "beat way". When a set phrase
  // names a track that isn't there, Autio gets a go at the sentence instead.
  async knowsTracks(actions) {
    const named = actions.filter((a) => a.track);
    if (!named.length) return true;
    const tracks = await this.adapter.list('tracks');
    return named.every((a) => findTrack(tracks, a.track, this.session.daw.armed).track);
  }

  remember(actions) {
    const moves = actions.filter((a) => MIXER_MOVES.has(a.type));
    if (moves.length) this.recent = moves;
  }

  // "Do it" on an AI plan. Each plan runs once.
  async approve(messageId) {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg?.plan || msg.planState !== 'waiting' || this.busy) return false;
    msg.planState = 'done';
    return this.exclusive(() => this.run(msg.plan.map((p) => p.action)));
  }

  dismiss(messageId) {
    const msg = this.messages.find((m) => m.id === messageId);
    if (msg?.planState === 'waiting') msg.planState = 'dismissed';
    this.onChange();
  }

  // What the AI gets to know about the session. No audio, no file paths.
  async context() {
    const s = this.session.snapshot();
    const list = async (name) => {
      try {
        return await this.adapter.list(name);
      } catch {
        return [];
      }
    };
    const [tracks, channels] = [await list('tracks'), await list('channels')];
    return {
      connected: s.daw.connected,
      tempo: s.daw.tempo || null,
      playing: Boolean(s.daw.playing),
      style: s.style,
      punch: s.punch,
      takeStartBar: s.takeStartBar,
      armed: s.daw.armed.map((a) => a.name),
      mixer: tracks.map((t) => ({ name: t.name, db: t.db, pan: Math.round(t.pan * 100), muted: t.muted })),
      channelRack: channels.map((c) => c.name),
      canEq: !(s.daw.api < EQ_API),
      bridges: tracks.filter((t) => this.bridgeOn(t)?.hears).map((t) => t.name),
      oldBridge: (this.ears?.bridges() || []).filter((b) => !b.hears).map(oldBridge)[0] || '',
    };
  }

  // ---- hearing ----------------------------------------------------------------

  // The Bridge sitting on a mixer track, if any. FL doesn't always tell a plugin which track
  // it is on, so a lone unnamed one counts as the vocal's.
  bridgeOn(track) {
    const list = this.ears?.bridges() || [];
    const key = (x) => String(x || '').trim().toLowerCase();
    const named = list.find((b) => key(b.track) === key(track.name) || (track.index === 0 && key(b.track) === 'master'));
    if (named) return named;
    const nameless = list.filter((b) => !b.track);
    const lead = VOCAL_TRACK.test(track.name) && !/ad.?lib|double|dbl|harmon|\bbg/i.test(track.name);
    return nameless.length === 1 && lead ? nameless[0] : null;
  }

  // Listen for a few seconds, say what stands out, and offer the fixes as a plan.
  async listen(what) {
    const tracks = await this.adapter.list('tracks');
    const master = tracks.find((t) => t.index === 0);
    const lead = findTrack(tracks, 'vocal', this.session.daw.armed).track;
    const track = what === 'mix' ? master : tracks.find((t) => t.name === what);
    const bridge = track && this.bridgeOn(track);
    if (!bridge) throw new Error(`I can't hear ${what === 'mix' ? 'the whole song' : what} yet. Put the AutioEngineer Bridge on ${what === 'mix' ? 'the Master' : what} in FL, then ask me again.`);
    if (!bridge.hears) throw new Error(oldBridge({ ...bridge, track: track.name }));
    const leadBridge = what === 'mix' && lead ? this.bridgeOn(lead) : null;
    this.say('ae', this.session.daw.playing ? 'Listening. Let it play.' : 'Listening. Press play on the part you want me to check.');
    const { ok, error, heard } = await this.ears.listen({ ids: [bridge.id, leadBridge?.hears && leadBridge.id].filter(Boolean) });
    if (!ok) throw new Error(error);
    const m = heard[bridge.id];
    if (!m.heard) throw new Error(`I didn't hear anything on ${track.name}. Press play on a part where it's loud, then ask me again.`);
    const kind = what === 'mix' ? 'mix' : VOCAL_TRACK.test(track.name) ? 'vocal' : 'mix';
    const found = judge(m, kind).map((f) => ({ ...f, on: track.name }));
    const voice = leadBridge && heard[leadBridge.id];
    if (voice?.heard) {
      // The Bridge hears the insert before its fader.
      const b = balance(voice.lufs + (lead.db || 0), m.lufs);
      if (b) found.unshift({ ...b, on: lead.name });
    }
    const moves = found.filter((f) => f.move).map((f) => cleanAction({ ...f.move, track: f.on })).filter(Boolean).slice(0, 4);
    const text = [
      `I listened to ${what === 'mix' ? 'the song' : track.name} for ${Math.round(m.seconds)} seconds.`,
      what !== 'mix' || !voice?.heard ? '' : `The vocal is about ${Math.round(m.lufs - voice.lufs - (lead.db || 0))} dB under it.`,
      kind === 'mix' && what !== 'mix' ? '' : levels(m, kind),
      found.length ? `What stands out: ${found.map((f) => f.say).join('; ')}.` : 'Nothing stands out as wrong. From here it\'s taste.',
    ].filter(Boolean).join(' ');
    this.remember(moves);
    this.say('ae', text, moves.length ? { plan: moves.map((action) => ({ action, text: describeAction(action) })), planState: 'waiting' } : {});
  }

  // Before suggesting an EQ cut, listen for where the build-up really is.
  async aim(moves) {
    if (!this.ears || !this.session.daw.playing) return;
    const tracks = await this.adapter.list('tracks');
    for (const a of moves.filter((x) => x.type === 'eq' && x.db < 0)) {
      const track = tracks.find((t) => t.name === a.track);
      const bridge = track && this.bridgeOn(track);
      if (!bridge?.hears) continue;
      const { ok, heard } = await this.ears.listen({ ids: [bridge.id], seconds: 3, patience: 6 });
      const m = ok && heard[bridge.id];
      if (m?.heard) a.hz = worst(m, ...BUILD_UP[a.band]);
    }
  }

  // ---- carrying moves out -------------------------------------------------------

  // Stops at the first move that fails, and says what was already done.
  async run(actions, after = '') {
    this.remember(actions);
    const done = [];
    for (const action of actions) {
      try {
        done.push(await this.act(action));
      } catch (err) {
        const before = done.filter(Boolean).length ? `${done.filter(Boolean).join(' ')} Then I got stuck: ` : '';
        this.say('ae', before + (err.message || err), { bad: true });
        return;
      }
    }
    this.say('ae', [...done, after].filter(Boolean).join(' '));
  }

  act(action) {
    return CONTROL.has(action.type) ? this.control(action) : this[`do_${action.type}`](action);
  }

  record(text, undo) {
    this.n += 1;
    this.log = [...this.log, { id: `l${this.n}`, text, state: 'done', undo }];
  }

  async undo(entryId) {
    const entry = entryId ? this.log.find((e) => e.id === entryId) : [...this.log].reverse().find((e) => e.state === 'done');
    if (!entry || entry.state !== 'done') throw new Error('Nothing to undo.');
    await entry.undo();
    entry.state = 'undone';
    return `Undid: ${entry.text}.`;
  }

  undoFromLog(entryId) {
    return this.exclusive(async () => this.say('ae', await this.undo(entryId)));
  }

  async control({ type }) {
    const s = this.session;
    const need = (ok, why) => {
      if (!ok) throw new Error(why || `${s.statusText().title}. ${s.statusText().detail}`);
    };
    switch (type) {
      case 'go':
        need(s.go());
        return s.job?.rolling ? 'Rolling back, get ready.' : 'Recording.';
      case 'redo':
        need(s.redo());
        return 'Running it back.';
      case 'stop':
        s.stop();
        return 'Stopped.';
      case 'keep':
        need(s.keep(), 'There is no take waiting. Record one first.');
        return 'Kept.';
      case 'double':
        need(s.double(), 'There is no take waiting. Record one first.');
        return 'Kept. Arm your double track, then say go.';
      case 'undo':
        return this.undo();
      default: // playbeat
        need(this.lastPattern, 'I have not written a beat yet. Try "make a trap beat".');
        await this.adapter.order('playpattern', { pat: this.lastPattern });
        return 'Playing the pattern.';
    }
  }

  // Take set-up: remember how it was, so it can be undone.
  setup(text, change) {
    const s = this.session;
    if (s.job) throw new Error('A take is rolling. Stop it first.');
    const was = { style: s.style, punch: { ...s.punch }, selectedLine: s.selectedLine, takeStartBar: s.takeStartBar };
    change(s);
    this.record(text, () => {
      if (s.job) throw new Error('A take is rolling. Stop it first.');
      s.style = was.style;
      s.punch = was.punch;
      s.selectedLine = was.selectedLine;
      s.takeStartBar = was.takeStartBar;
      s.emit();
    });
    return `${text}.`;
  }

  // Bars of a lyric section, from the bar numbers in the lyric sheet.
  sectionRange(name) {
    const { lines, options } = this.session;
    const want = sectionKey(name);
    const inSection = (l) => l.kind === 'line' && l.bar && (sectionKey(l.section) === want || sectionKey(l.section).replace(/\d+$/, '') === want);
    const first = lines.findIndex(inSection);
    if (first < 0) throw new Error(`I don't know where the ${name} starts. In Lyrics, put it under [${name[0].toUpperCase()}${name.slice(1)}] and set the bar on its first line.`);
    const inBar = lines[first].bar;
    const { section } = lines[first];
    let last = inBar;
    for (const l of lines.slice(first)) {
      if (l.kind === 'section' && l.text !== section) {
        const next = lines.slice(lines.indexOf(l)).find((x) => x.kind === 'line' && x.bar > last);
        if (next) return { inBar, outBar: next.bar };
        break;
      }
      if (l.kind === 'line' && l.bar) last = Math.max(last, l.bar);
    }
    return { inBar, outBar: last + options.defaultLineBars };
  }

  do_style({ style }) {
    return this.setup(describeAction({ type: 'style', style }), (s) => s.setStyle(style));
  }

  do_punch(a) {
    const range = a.section ? this.sectionRange(a.section) : { inBar: a.inBar, outBar: a.outBar || a.inBar + this.session.options.defaultLineBars };
    if (range.outBar <= range.inBar) throw new Error('The punch-out has to be after the punch-in.');
    return this.setup(`Punch set to bars ${range.inBar}-${range.outBar}`, (s) => {
      s.selectedLine = null;
      s.setStyle('punch-in');
      s.setPunch(range.inBar, range.outBar);
    });
  }

  do_start(a) {
    const bar = a.section ? this.sectionRange(a.section).inBar : a.bar;
    return this.setup(`One take from bar ${bar}`, (s) => {
      s.setStyle('one-take');
      s.setTakeStartBar(bar);
    });
  }

  async do_preroll({ bars }) {
    if (this.session.job) throw new Error('A take is rolling. Stop it first.');
    const was = this.session.options.preRollBars;
    const value = Math.min(8, Math.max(0, Math.round(bars)));
    await this.setPreRoll(value);
    const text = describeAction({ type: 'preroll', bars: value });
    this.record(text, () => this.setPreRoll(was));
    return `${text}.`;
  }

  async target(said) {
    const { track, error } = findTrack(await this.adapter.list('tracks'), said, this.session.daw.armed);
    if (error) throw new Error(error);
    return { track: track.index, name: track.name };
  }

  async do_volume({ track, db }) {
    const t = await this.target(track);
    const r = await this.adapter.order('nudge', { ...t, db });
    const text = `${t.name} ${r.was} to ${r.db} dB`;
    this.record(text, () => this.adapter.order('setvol', { ...t, value: r.prev }));
    return `${text}.`;
  }

  async do_pan({ track, pan }) {
    const t = await this.target(track);
    const r = await this.adapter.order('setpan', { ...t, value: Math.max(-100, Math.min(100, pan)) / 100 });
    const text = `${t.name} panned ${panText(pan)}`;
    this.record(text, () => this.adapter.order('setpan', { ...t, value: r.prev }));
    return `${text}.`;
  }

  async do_eq({ track, band, db, hz }) {
    const t = await this.target(track);
    const b = EQ_BANDS[band].band;
    const bridge = this.bridgeOn({ index: t.track, name: t.name });
    if (bridge?.eq) return this.bridgeEq(t.name, bridge, b, db, hz);
    if (this.session.daw.api < EQ_API) throw new Error(`Your FL version doesn't let me turn its EQ. Put the AutioEngineer Bridge on ${t.name} and I can.`);
    const r = await this.adapter.order('seteq', { ...t, band: b, db, hz });
    const text = `${t.name} EQ ${dbText(db)} around ${r.hz} Hz`;
    this.record(text, () => this.adapter.order('puteq', { ...t, band: b, gain: r.prevgain, freq: r.prevfreq }));
    return `${text}.`;
  }

  // The Bridge has an EQ of its own, so this works on every FL version.
  async bridgeEq(name, bridge, band, db, hz) {
    const send = async (order) => {
      const r = await this.ears.request(bridge.id, order);
      if (!r.ok) throw new Error(r.error);
      return r;
    };
    const was = (await send({ t: 'getEq' })).eq[band];
    const to = Math.max(-EQ_LIMIT, Math.min(EQ_LIMIT, was.db + db));
    await send({ t: 'eq', band, db: to, hz });
    const text = `${name} EQ ${dbText(db)} around ${hz} Hz${was.db ? `, now ${dbText(to)}` : ''}`;
    this.record(text, () => send({ t: 'eq', band, db: was.db, hz: was.hz }));
    return `${text}.`;
  }

  async do_knob(a) {
    const { plugin, error } = await this.rack.find({ said: a.plugin, track: a.track, control: a.control });
    if (error) throw new Error(error);
    const controls = await this.rack.controls(plugin);
    const { control, sign, error: none } = this.rack.pick(plugin, controls, a.control);
    if (none) throw new Error(none);
    const how = a.to !== undefined ? { goal: goal(a.to, a.unit, control.text) } : a.at ? { value: a.at === 'max' ? 1 : 0 } : { by: sign * nudge(a.way, a.size) };
    const r = await this.rack.turn(plugin, control, how);
    if (Math.abs(r.to - r.from) < 1e-5) return `${plugin.name} ${control.name} is already there${r.now ? `, at ${r.now}` : ''}.`;
    const pct = (v) => `${Math.round(v * 100)}%`;
    const text = `${plugin.name}${plugin.track ? ` on ${plugin.track}` : ''}: ${control.name} ${r.was && r.now && r.was !== r.now ? `${r.was} to ${r.now}` : `${pct(r.from)} to ${pct(r.to)}`}`;
    this.record(text, r.undo);
    return `${text}.`;
  }

  async do_plug({ plugin: said, track, on }) {
    const { plugin, error } = await this.rack.find({ said, track });
    if (error) throw new Error(error);
    const r = await this.rack.power(plugin, on);
    const text = `${plugin.name}${plugin.track ? ` on ${plugin.track}` : ''} ${on ? 'on' : 'off'}`;
    if (!r.changed) return `${plugin.name} was already ${on ? 'on' : 'off'}.`;
    this.record(text, r.undo);
    return `${text}.`;
  }

  // "What's on my screen?" { do: 'look' }   "Where is the snap menu?" { do: 'find', what }
  async lookAt({ do: what, what: target }) {
    if (!this.eyes) throw new Error('I can only see your screen from the desktop app.');
    this.say('ae', what === 'find' ? `Looking for ${target}.` : 'Looking at your screen.');
    const seen = await this.eyes.look();
    if (!seen.ok) throw new Error(seen.error);
    if (what === 'find') {
      const hit = locate(seen.lines, target);
      if (!hit) { this.say('ae', `I don't see the word "${target}" on this screen. It may be an icon, or in a window that isn't open.`); return; }
      this.eyes.point(hit.box);
      this.say('ae', `"${hit.text}" is at the ${whereabouts(hit.box, seen.size)} of your screen. I put a ring around it.`.replace('at the middle', 'in the middle'));
      return;
    }
    const fl = await this.adapter.order('look').catch(() => null);
    const r = explain({ lines: seen.lines, fl });
    const plugin = r.plugin && await this.rack.inFront(fl);
    this.say('ae', plugin ? await this.rack.explain(plugin) : r.say || `${fl.plugin} is in front.`);
  }

  // ---- lyrics -------------------------------------------------------------------

  // { do: 'write' | 'ideas' | 'rewrite' | 'rhyme', ... } from writer/request.mjs.
  // Writing and downloading take a while, so they run on the side and the chat stays free.
  async compose(order) {
    if (!this.pen) throw new Error('I can only write from the desktop app.');
    if (order.do === 'rhyme') {
      const r = await this.pen.rhymes(order.word);
      if (!r.ok) throw new Error(r.error);
      if (!r.full.length && !r.near.length) { this.say('ae', `Nothing everyday rhymes with "${order.word}". Turn the line around so it ends on another word.`); return; }
      this.say('ae', [r.full.length ? `Rhymes with "${order.word}": ${r.full.join(', ')}.` : `No clean rhyme for "${order.word}".`, r.near.length ? `Close enough to rap: ${r.near.join(', ')}.` : ''].filter(Boolean).join(' '));
      return;
    }
    if (order.do === 'rewrite') {
      this.say('ae', 'I don\'t rewrite your words on my own. Tell me what the part is about, like "write a hook about my first car", and I\'ll give you lines to pick from.');
      return;
    }
    if (this.writing) throw new Error('I\'m still on the last one. Say "stop" if you don\'t need it.');
    this.wanted = order;
    if (!await this.pen.ready()) {
      const action = cleanAction({ type: 'getwriter' });
      this.say('ae', 'To write lyrics I need the lyric writer on this computer. It\'s free, it\'s one 2.5 GB download, and after that it works offline. Nothing you write leaves this computer.', { plan: [{ action, text: describeAction(action) }], planState: 'waiting' });
      return;
    }
    if (this.session.snapshot().daw.recording) throw new Error('You\'re recording, and writing would eat into the computer. Ask me again after the take.');
    this.background(() => this.write(order));
  }

  background(work) {
    this.writing = true;
    this.side = work().catch((err) => this.say('ae', err.message || String(err), { bad: true })).finally(() => { this.writing = false; this.onChange(); });
  }

  async write(order) {
    const sheet = parseLyrics(this.lyrics.get()).filter((l) => l.kind === 'line').map((l) => l.text);
    const msg = this.say('ae', order.do === 'ideas' ? 'Thinking of something to write about.' : 'Writing. This takes up to a minute.');
    const lines = [];
    const r = await this.pen.write({ ...order, sheet }, (line) => { lines.push(line); msg.text = lines.join('\n'); this.onChange(); });
    if (!r.ok) throw new Error(r.error);
    if (order.do === 'ideas') {
      msg.text = r.ideas.length ? `Pick one and answer it out loud, then tell me "write a verse about" that:\n${r.ideas.join('\n')}` : 'I came up empty. Tell me one thing that happened to you this week and I\'ll start from there.';
      this.onChange();
      return;
    }
    if (!r.lines.length) return;
    const action = cleanAction({ type: 'lyrics', section: order.part, lines: r.lines });
    this.messages = this.messages.filter((m) => m !== msg);
    this.say('ae', 'Here\'s a first draft. Say "another one" for a different take, or change any word after you add it.', { plan: [{ action, text: describeAction(action) }], planState: 'waiting', lyrics: true });
  }

  async do_getwriter() {
    if (this.writing) return 'It\'s already on the way.';
    this.background(async () => {
      const msg = this.say('ae', 'Downloading the lyric writer: 0%');
      const r = await this.pen.get((n) => { msg.text = `Downloading the lyric writer: ${n}%`; this.onChange(); });
      if (!r.ok) throw new Error(r.error);
      msg.text = 'The lyric writer is ready.';
      this.onChange();
      if (this.wanted) await this.write(this.wanted);
    });
    return 'You can keep working while it downloads.';
  }

  // Why doesn't it work? With no name: which ones don't.
  async troubleshoot(name) {
    if (!this.fixer) throw new Error('I can only look into plugins from the desktop app.');
    if (!name) { this.say('ae', await this.fixer.broken()); return; }
    this.say('ae', `Looking at ${name}. This can take a minute.`);
    const r = await this.fixer.diagnose(name);
    const moves = (r.fixes || []).map((f) => cleanAction({ type: 'pluginfix', id: f.id, text: f.text })).filter(Boolean);
    this.say('ae', r.say, moves.length ? { plan: moves.map((action) => ({ action, text: action.text })), planState: 'waiting' } : {});
  }

  async do_pluginfix({ id, text }) {
    const r = await this.fixer.fix(id);
    if (!r.ok) throw new Error(r.error);
    if (r.canUndo) this.record(text, async () => { const u = await this.fixer.unfix(id); if (!u.ok) throw new Error(u.error); });
    return r.say;
  }

  // { do: 'list' } or { do: 'explain', plugin, track }
  async aboutPlugins({ do: what, plugin: said, track }) {
    if (what === 'list') {
      const loaded = await this.rack.all();
      const there = loaded.filter((p) => p.track === track);
      const all = there.length ? there : loaded;
      if (!all.length) return 'I don\'t see any plugins loaded in FL. If there are some, install the FL script again from Settings and restart FL.';
      const by = new Map();
      for (const p of all) by.set(p.track || 'No track', [...(by.get(p.track || 'No track') || []), p.name]);
      return `Loaded right now: ${[...by].slice(0, 12).map(([t, n]) => `${n.join(', ')} on ${t}`).join('; ')}. Ask me about any of them.`;
    }
    const { plugin, error } = await this.rack.find({ said, track });
    if (plugin) return this.rack.explain(plugin);
    const general = describeKind(said);
    return general ? `${general} It isn't loaded right now, so I can't turn it yet.` : error;
  }

  async do_width({ track, width }) {
    const t = await this.target(track);
    const r = await this.adapter.order('setwidth', { ...t, value: width / 100 });
    const text = `${t.name} ${widthText(width)}`;
    this.record(text, () => this.adapter.order('setwidth', { ...t, value: r.prev }));
    return `${text}.`;
  }

  async do_tempo({ bpm }) {
    const r = await this.adapter.order('settempo', { bpm });
    const text = `Tempo ${Number(r.prev)} to ${bpm} BPM`;
    this.record(text, () => this.adapter.order('settempo', { bpm: r.prev }));
    return `${text}.`;
  }

  do_mute(a) {
    return this.toggle(a, 'setmute', a.on ? 'muted' : 'unmuted');
  }

  do_solo(a) {
    return this.toggle(a, 'setsolo', a.on ? 'soloed' : 'unsoloed');
  }

  async toggle({ track, on }, order, word) {
    const t = await this.target(track);
    const r = await this.adapter.order(order, { ...t, on: on ? 1 : 0 });
    const text = `${t.name} ${word}`;
    if (Number(r.prev) === (on ? 1 : 0)) return `${t.name} was already ${word}.`;
    this.record(text, () => this.adapter.order(order, { ...t, on: r.prev }));
    return `${text}.`;
  }

  async do_beat(beat) {
    const roles = [...new Set(beat.patterns.flatMap((p) => p.rows.map((r) => r.role)))];
    const { map, missing } = mapRoles(await this.adapter.list('channels'), roles);
    if (!Object.keys(map).length) throw new Error('I need sounds to play. Drop a kick, clap, hat and 808 into the Channel Rack, named that way, then ask again.');
    const written = []; // newest last
    const takeBack = async () => {
      while (written.length) {
        const w = written[written.length - 1];
        await this.adapter.order(w.type, w.fields);
        written.pop();
      }
      this.lastPattern = null;
    };
    const names = [];
    try {
      for (const p of beat.patterns) {
        const rows = p.rows.filter((r) => map[r.role]);
        if (!rows.length) continue;
        const name = `AE ${beat.name} ${p.name}`;
        const { pat, prevname } = await this.adapter.order('newpattern', { name });
        written.push({ type: 'namepattern', fields: { pat, name: prevname } });
        for (const r of rows) {
          const c = map[r.role];
          // Only the 808 or bass follows notes; drums stay at the sample's own pitch.
          const hits = r.hits.map((h) => `${h.step}:${h.velocity}${r.role === 'bass' && h.note ? `:${h.note}` : ''}`).join(' ');
          const fields = { pat, ch: c.index, name: c.name, hits };
          written.push({ type: 'clearsteps', fields });
          await this.adapter.order('steps', fields);
        }
        if (!names.length) this.lastPattern = pat;
        names.push(name);
      }
    } catch (err) {
      await takeBack().catch(() => {});
      throw err;
    }
    this.beat = beat;
    this.record(`Wrote ${names.join(' and ')}`, takeBack);
    const tempo = this.session.daw.tempo;
    return [
      `Wrote ${names.length === 1 ? 'a pattern' : `${names.length} patterns`} in FL: ${names.join(', ')}.`,
      missing.length ? `No channel for ${missing.map((r) => ROLES[r].label).join(', ')}, so I left ${missing.length === 1 ? 'that' : 'those'} out.` : '',
      beat.bpm && tempo && Math.abs(beat.bpm - tempo) >= 2 ? `It's made for about ${beat.bpm} BPM and your project is at ${tempo}.` : '',
      'Paint them onto the playlist to build the song; FL doesn\'t let me place them for you.',
    ].filter(Boolean).join(' ');
  }

  do_lyrics({ section, lines }) {
    const before = this.lyrics.get() || '';
    const after = `${before.trimEnd()}${before.trim() ? '\n\n' : ''}${section ? `[${section}]\n` : ''}${lines.join('\n')}`;
    this.lyrics.set(after);
    const text = describeAction({ type: 'lyrics', section, lines });
    this.record(text, () => {
      if (this.lyrics.get() !== after) throw new Error('The lyric sheet changed since then. Take the lines out in the Lyrics tab.');
      this.lyrics.set(before);
    });
    return `Added ${lines.length} line${lines.length === 1 ? '' : 's'} to your lyric sheet.`;
  }
}
