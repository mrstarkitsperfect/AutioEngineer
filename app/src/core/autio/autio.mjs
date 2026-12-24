// Autio: AutioEngineer's own AI. Sentence in, reply and moves out.
//
//   const autio = new Autio(fs.readFileSync('autio.bin'));
//   autio.ask({ text: 'my vocal feels buried', context: { mixer: [{ name: 'Lead Vox', db: 0 }], tempo: 140 } })
//   -> { reply, actions: [...], direct: false }
//
// net.mjs understands the sentence; this file decides what an engineer would do about it.
// It never returns an action that records: only the artist starts a take.

import { findTrack } from '../tracks.mjs';
import { EQ_BANDS } from '../actions.mjs';
import { compose, tweak } from './composer.mjs';
import { readRequest } from '../writer/request.mjs';
import { ANSWERS, CANT, FIXES, WHO } from './knowledge.mjs';
import { Net } from './net.mjs';
import { words } from './words.mjs';

const NUMBERS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'.split(' ');
const toNumber = (s) => (NUMBERS.includes(s) ? NUMBERS.indexOf(s) : Number(s));
const SIZE = { SMALL: 1, MED: 2, BIG: 4 };
const PAN = { SMALL: 15, MED: 35, BIG: 100 };
const SECTIONS = { SEC_HOOK: 'hook', SEC_VERSE: 'verse', SEC_VERSE1: 'verse 1', SEC_VERSE2: 'verse 2', SEC_VERSE3: 'verse 3', SEC_BRIDGE: 'bridge', SEC_INTRO: 'intro', SEC_OUTRO: 'outro', SEC_PREHOOK: 'prehook' };
const MIXER = new Set(['volume', 'pan', 'mute', 'solo', 'eq', 'width', 'knob']);
const SURE = 0.85; // below this, a request waits for a yes even when it is a clear command
const LOST = 0.4; // below this, better to ask again than to guess

const VOCALISH = /vox|vocal|voice|lead|\bmic\b|ad.?lib|double|dbl|harmon|\bbg|stack|choir/i;
const LEADISH = /vox|vocal|voice|\blead\b|\bmic\b/i;
const BACKING = /ad.?lib|double|dbl|harmon|\bbg|back|stack|choir/i;
const LOWISH = /808|bass|\bsub\b|kick/i;

const listText = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// "pro-q's" -> "pro-q", unless a track is really called that.
const owner = (said, names) => (names.some((n) => n.toLowerCase() === said.toLowerCase()) ? said : said.replace(/(['’]s|(?<=s)['’])$/i, ''));

export class Autio {
  constructor(model) {
    this.net = new Net(model);
  }

  // What the sentence means: { moves: [['VOL', 'my vocal', 'UP', 'SMALL'], ...], sure }
  understand(text, trackNames = []) {
    const known = new Set(trackNames.flatMap((n) => words(n).map((w) => w.word)));
    const got = this.net.read(text, known);
    if (!got) return { moves: [], sure: 0 };
    const moves = [[]];
    for (const t of got.program) {
      if (t === ';') moves.push([]);
      else moves[moves.length - 1].push(typeof t === 'string' ? t : { said: owner(String(text).slice(t.start, t.end), trackNames) });
    }
    return { moves: moves.filter((m) => m.length), sure: got.sure };
  }

  // context: { mixer: [{ name, db, pan, muted }], armed: [names], tempo, playing, canEq, bridges: [names] }
  //   canEq: the mixer's own EQ can be turned. bridges: tracks with a Bridge, which can be
  //   heard and EQ'd whatever the FL version.
  // recent: the last mixer moves made or suggested. beat: the last beat action.
  // direct: true when the artist plainly asked for exactly these moves.
  ask({ text, context = {}, recent = [], beat = null }) {
    const mixer = (context.mixer || []).map((t, index) => ({ ...t, index }));
    const { moves, sure } = this.understand(text, mixer.map((t) => t.name));
    if (!moves.length || sure < LOST) return { reply: "I'm not sure what you mean. Say it another way, or tell me the track and what bothers you about it.", actions: [], direct: false, sure, about: null };
    const work = new Work({ text, mixer, context, recent, beat });
    for (const m of moves) work.take(m);
    const answer = work.answer();
    if (sure < SURE && answer.actions.length) {
      answer.reply = `Let me check I got that right. ${answer.reply}`.trim();
      answer.direct = false;
    }
    if (sure < SURE && answer.control) {
      answer.reply = answer.control === 'undo' ? 'Want the last move taken back? Say "undo".' : 'Want to hear the beat? Say "play it".';
      delete answer.control;
    }
    // For callers that need to know whether this was a studio request at all.
    return { ...answer, sure, about: moves[0][0] };
  }
}

// One request being worked out: collects what to say and what to do.
class Work {
  constructor({ text, mixer, context, recent, beat }) {
    Object.assign(this, { text, mixer, context, recent, beat });
    this.eqAnywhere = context.canEq !== false;
    this.bridged = new Set(context.bridges || []);
    this.ask = null; // what the app has to go and find out: { plugins }, { screen } or { write }
    this.listen = null; // 'mix' or a track name, when the answer needs a listen first
    this.says = [];
    this.actions = [];
    this.direct = true;
    this.control = null;
  }

  answer() {
    const reply = [...new Set(this.says)].join(' ') || (this.actions.length && !this.direct ? 'Here is what I would do.' : '');
    const out = { reply, actions: this.actions, direct: this.direct && this.actions.length > 0 };
    if (this.control && !this.actions.length) out.control = this.control;
    if (this.listen && !this.actions.length) out.listen = this.listen;
    if (this.ask && !this.actions.length) Object.assign(out, this.ask);
    return out;
  }

  say(text) { this.says.push(text); }

  add(action) {
    // Two moves on one fader become one.
    const twin = action.type === 'volume' && this.actions.find((a) => a.type === 'volume' && a.track === action.track);
    if (twin) twin.db += action.db;
    else this.actions.push(action);
  }

  suggest(action) {
    this.direct = false;
    this.add(action);
  }

  find(said) {
    const armed = (this.context.armed || []).map((n) => this.mixer.find((t) => t.name === n)).filter(Boolean);
    const clean = String(said).trim().replace(/^(the|my|that|this|those|these|all the|one)\s+/i, '').replace(/^(all the|the|my)\s+/i, '');
    return findTrack(this.mixer, clean, armed);
  }

  canEq(t) { return Boolean(t) && (this.eqAnywhere || this.bridged.has(t.name)); }

  byHand(t, db, hz) { return `Your FL version doesn't let me turn its EQ. Put the AutioEngineer Bridge on ${t.name} and I can turn it there. By hand: open Fruity Parametric EQ 2 and ${db < 0 ? 'cut' : 'add'} about ${Math.abs(db)} dB around ${hz} Hz.`; }

  // The track a move is about. Says why and returns null when there isn't one.
  track(ref) {
    if (ref === 'ALL') {
      if (!this.mixer[0]) this.say('I can\'t see your mixer yet.');
      return this.mixer[0] || null; // the master
    }
    if (ref === 'IT') {
      // Only when they really pointed back. A name Autio doesn't know must not move the last track.
      if (!/\b(it|its|it's|that|thats|that's|this|them|those|these|one)\b/i.test(this.text)) { this.say('Which track do you mean? I don\'t see that one in the mixer.'); return null; }
      const last = [...this.actions, ...this.recent].reverse().find((a) => a.track);
      if (last) return this.mixer.find((t) => t.name === last.track) || { name: last.track };
      this.say('Which track do you mean?');
      return null;
    }
    const { track, error } = this.find(ref.said);
    if (!track) this.say(error);
    return track || null;
  }

  lead() { return this.mixer.find((t) => LEADISH.test(t.name) && !BACKING.test(t.name)) || this.find('vocal').track || null; }

  beatTrack() { return this.find('beat').track || null; }

  take([op, ...args]) {
    const does = `on${op}`;
    if (this[does]) this[does](...args);
    else this.onUNK();
  }

  // ---- plain requests ---------------------------------------------------------

  onVOL(ref, way, size) {
    const t = this.track(ref);
    if (!t) return;
    const amount = typeof size === 'object' ? toNumber(size.said) : SIZE[size] ?? 2;
    if (amount) this.add({ type: 'volume', track: t.name, db: way === 'DOWN' ? -amount : amount });
  }

  onPAN(ref, way, size) {
    const t = this.track(ref);
    if (!t) return;
    const amount = way === 'CENTER' ? 0 : typeof size === 'object' ? Math.min(100, toNumber(size.said)) : PAN[size] ?? 35;
    this.add({ type: 'pan', track: t.name, pan: way === 'LEFT' ? -amount : amount });
  }

  onEQ(ref, band, way, size) {
    const t = this.track(ref);
    if (!t) return;
    const key = band?.toLowerCase();
    const amount = typeof size === 'object' ? toNumber(size.said) : { SMALL: 1.5, MED: 3, BIG: 6 }[size] ?? 3;
    if (!EQ_BANDS[key] || !amount) return;
    if (!this.eq(t, key, way === 'DOWN' ? -amount : amount, null, true)) this.say(this.byHand(t, way === 'DOWN' ? -amount : amount, EQ_BANDS[key].hz));
  }

  eq(t, band, db, hz = null, direct = false) {
    if (!this.canEq(t)) return false;
    const action = { type: 'eq', track: t.name, band, db, hz: hz || EQ_BANDS[band].hz };
    if (direct) this.add(action);
    else this.suggest(action);
    return true;
  }

  toggle(type, on, ref) {
    const t = this.track(ref);
    if (t) this.add({ type, track: t.name, on });
  }

  onMUTE(ref) { this.toggle('mute', true, ref); }

  onUNMUTE(ref) {
    // "Turn my de-esser back on" reads like a mute, but nothing on the mixer has that name.
    if (ref?.said && !/mute/i.test(this.text) && !findTrack(this.mixer, ref.said, this.context.armed).track) { this.onPOWER('ON', ref); return; }
    this.toggle('mute', false, ref);
  }

  onSOLO(ref) { this.toggle('solo', true, ref); }

  onUNSOLO(ref) { this.toggle('solo', false, ref); }

  onSTYLE(which) { this.add({ type: 'style', style: which === 'ONETAKE' ? 'one-take' : 'punch-in' }); }

  onPUNCH(a, link, b) {
    if (SECTIONS[a]) this.add({ type: 'punch', section: SECTIONS[a] });
    else if (a?.said) {
      const inBar = toNumber(a.said);
      const second = b?.said ? toNumber(b.said) : null;
      const outBar = second === null ? null : link === 'FOR' ? inBar + second : second;
      if (outBar !== null && outBar <= inBar) { this.say('The punch-out has to be after the punch-in. Which bars?'); return; }
      this.add({ type: 'punch', inBar, outBar });
    }
    this.say('Say go when you\'re ready.');
  }

  onSTART(a) {
    if (SECTIONS[a]) this.add({ type: 'start', section: SECTIONS[a] });
    else if (a?.said) this.add({ type: 'start', bar: toNumber(a.said) });
    this.say('Say go when you\'re ready.');
  }

  onPREROLL(n) { this.add({ type: 'preroll', bars: n === 'ZERO' ? 0 : toNumber(n?.said) }); }

  onTEMPO(a, b) {
    const now = Number(this.context.tempo) || 0;
    if (a?.said) { this.add({ type: 'tempo', bpm: toNumber(a.said) }); return; }
    if (!now) { this.say('Which tempo?'); return; }
    const by = b?.said ? toNumber(b.said) : { SMALL: 3, MED: 8, BIG: 15 }[b] ?? 8;
    this.add({ type: 'tempo', bpm: Math.round((a === 'DOWN' ? now - by : now + by) * 10) / 10 });
  }

  // ---- "a bit more", "other way", "same on the double" ------------------------

  last() {
    const list = this.actions.length ? this.actions : this.recent;
    return [...list].reverse().find((a) => MIXER.has(a.type)) || null;
  }

  again(size, back) {
    const a = this.last();
    if (!a) {
      if (this.beat) this.onTWEAK('ALL', back ? 'SIMPLE' : 'BUSY');
      else this.say('More of what? Tell me the track.');
      return;
    }
    if (a.type === 'knob') {
      const way = (a.way || 'UP') === (back ? 'DOWN' : 'UP') ? 'UP' : 'DOWN';
      this.add({ type: 'knob', control: a.control, plugin: a.plugin, track: a.track, way, size });
      return;
    }
    const key = { volume: 'db', eq: 'db', pan: 'pan', width: 'width' }[a.type];
    if (!key) { this.say('That one is only on or off.'); return; }
    const was = a[key];
    const sign = Math.sign(was) || 1;
    // "Too much" gives half of it back; "more" adds the same again.
    const step = key === 'db' ? { SMALL: 1, MED: back ? Math.max(1, Math.abs(was) / 2) : Math.abs(was), BIG: Math.max(3, Math.abs(was) * 1.5) }[size] ?? 2 : { SMALL: 10, MED: 20, BIG: 40 }[size] ?? 20;
    const signed = sign * (back ? -1 : 1) * Math.min(key === 'db' ? 6 : 100, step);
    // Faders and EQ move by an amount; pan and width are set to a place.
    this.add({ ...a, [key]: key === 'db' ? Math.round(signed * 10) / 10 : Math.max(-100, Math.min(100, was + signed)) });
  }

  onMORE(size) { this.again(size, false); }

  onLESS(size) { this.again(size, true); }

  onFLIP() {
    const a = this.last();
    if (!a) { this.say('Flip what? Tell me the track.'); return; }
    if ('on' in a) this.add({ ...a, on: !a.on });
    else if (a.type === 'knob') this.add({ type: 'knob', control: a.control, plugin: a.plugin, track: a.track, way: a.way === 'DOWN' ? 'UP' : 'DOWN', size: 'BIG' });
    else if (a.type === 'volume' || a.type === 'eq') this.add({ ...a, db: -2 * a.db });
    else this.add({ ...a, [a.type]: -a[a.type] });
  }

  onSAME(ref) {
    const a = this.last();
    const t = this.track(ref);
    if (!t) return;
    if (a) this.add({ ...a, track: t.name });
    else this.say(`What should I do to ${t.name}?`);
  }

  // ---- plugins ------------------------------------------------------------------

  // "... on my vocal": the track, when they said one that is really there.
  where() {
    const said = /\bon (?:the |my )?([a-z][a-z0-9 '-]*?)(?: (?:to|by|up|down|a|at|please|right|now|for|all|off|back)\b.*)?[.?!]*$/i.exec(this.text)?.[1];
    const { track } = said ? this.find(said) : {};
    return track?.name || null;
  }

  onKNOB(...args) {
    const after = (word) => args[args.indexOf(word) + 1]?.said || '';
    const control = args.includes('CTRL') ? after('CTRL') : '';
    const plugin = args.includes('PLUG') ? after('PLUG') : '';
    const action = { type: 'knob', control, plugin, track: this.where() };
    if (args.includes('TO')) {
      const n = after('TO');
      const unit = new RegExp(`${n.replace('.', '\\.')}\\s*(%|percent|khz|hz|k|ms|milliseconds?|seconds?|secs?|s|db|decibels?)(?![a-z])`, 'i').exec(this.text)?.[1] || '';
      this.add({ ...action, to: toNumber(n), unit });
    } else if (args.includes('MIN') && /\b(to|at) (zero|0)\b/i.test(this.text) && !/\ball the way\b/i.test(this.text)) {
      // Zero is a number: on an output knob it's 0 dB, not the bottom.
      this.add({ ...action, to: 0, unit: '' });
    } else if (args.includes('MAX') || args.includes('MIN')) this.add({ ...action, at: args.includes('MAX') ? 'max' : 'min' });
    else this.add({ ...action, way: args.includes('DOWN') ? 'DOWN' : 'UP', size: ['SMALL', 'BIG'].find((s) => args.includes(s)) || 'MED' });
  }

  onPOWER(way, ref) { if (ref?.said) this.add({ type: 'plug', plugin: ref.said, track: this.where(), on: way !== 'OFF' }); }

  onABOUT(ref) { this.ask = { plugins: { do: 'explain', plugin: ref?.said || '', track: this.where() } }; }

  onFIXPLUG(ref) { this.ask = { plugins: { do: 'fix', plugin: ref?.said || '' } }; }

  onSCREEN() { this.ask = { screen: { do: 'look' } }; }

  onWHERE(ref) { this.ask = { screen: { do: 'find', what: ref?.said || '' } }; }

  // ---- beats --------------------------------------------------------------------

  onBEAT(style, ...rest) {
    const at = (word) => rest[rest.indexOf(word) + 1]?.said;
    const moods = rest.filter((w) => typeof w === 'string' && w !== 'KEY' && w !== 'BPM');
    const key = rest.includes('KEY') ? at('KEY') : '';
    const bpm = rest.includes('BPM') ? toNumber(at('BPM')) : null;
    const tempo = bpm || Number(this.context.tempo) || 140;
    const id = style && style !== 'ANY' ? style.toLowerCase() : moods.includes('SAD') && tempo < 90 ? 'rnb' : tempo < 82 ? 'lofi' : tempo < 108 ? 'boombap' : 'trap';
    if (bpm && Math.abs(bpm - (Number(this.context.tempo) || 0)) >= 1) this.add({ type: 'tempo', bpm });
    const made = compose({ style: id, moods, key: key ? key[0].toUpperCase() + key.slice(1).toLowerCase() : '', bpm });
    this.beat = made;
    this.add(made);
  }

  onTWEAK(part, how) {
    if (!this.beat && how === 'NEW' && part === 'ALL') { this.onBEAT('ANY'); return; }
    if (!this.beat) { this.say('I haven\'t written a beat yet. Ask me for one first, like "make a dark trap beat".'); return; }
    this.beat = tweak(this.beat, part, how);
    this.add(this.beat);
  }

  // ---- what to do when something sounds wrong -------------------------------------

  // The track they mean, or the best guess when they said "it" or "my mix".
  about(ref, guess) {
    if (ref) {
      const { track } = this.find(ref.said);
      if (track && track.index !== 0) return track;
    }
    return guess;
  }

  onFEEL(problem, ref) {
    this.direct = false;
    const lead = this.lead();
    const beat = this.beatTrack();
    const low = this.mixer.find((t) => LOWISH.test(t.name) && !/kick/i.test(t.name)) || null;
    const named = this.about(ref, null);
    if (ref && !named && ref.said && !this.find(ref.said).track && !['BURIED', 'LATENCY', 'NOISE', 'PITCHY', 'OFFTIME'].includes(problem)) this.say(this.find(ref.said).error);
    const t = named || lead;
    const vol = (track, db) => track && this.suggest({ type: 'volume', track: track.name, db });
    const eq = (track, band, db, hz) => track && (this.eq(track, band, db, hz) || this.say(this.byHand(track, db, hz || EQ_BANDS[band].hz)));
    switch (problem) {
      case 'BURIED': {
        if (!t) break;
        if (t.muted) { this.say(`${t.name} is muted. That's why.`); this.suggest({ type: 'mute', track: t.name, on: false }); return; }
        const others = beat && beat !== t ? [beat] : this.mixer.filter((x) => x.index && x !== t && !VOCALISH.test(x.name) && !x.muted).slice(0, 4);
        if (t.db >= 2 && others.length) {
          this.say(`${t.name} is already pushed up, so I'd bring what's around it down instead.`);
          others.forEach((x) => vol(x, -2));
        } else {
          this.say(`I'd bring ${t.name} up${beat && beat !== t ? ' and give it room by easing the beat back' : ''}.`);
          vol(t, 1.5);
          if (beat && beat !== t) vol(beat, -1);
        }
        break;
      }
      case 'TOOLOUD': {
        const x = named || this.mixer.find((m) => m.index === 0);
        if (!x) break;
        this.say(`I'd start by pulling ${x.name} down.`);
        vol(x, -2.5);
        break;
      }
      case 'MUDDY':
        if (!t) break;
        this.say(`I'd clear some low mids out of ${t.name}${!named && beat && beat !== t ? ' and the beat' : ''}.`);
        eq(t, 'mid', -3, 300);
        if (!named && beat && beat !== t) eq(beat, 'mid', -1.5, 350);
        break;
      case 'HARSH':
        if (!t) break;
        this.say(`I'd soften the top of ${t.name}.`);
        eq(t, 'high', -2.5, 5000);
        break;
      case 'THIN':
        if (!t) break;
        this.say(`I'd put some body back into ${t.name}.`);
        eq(t, 'low', 2, 180);
        break;
      case 'BOOMY': {
        const x = named || low || t;
        if (!x) break;
        this.say(`I'd tighten the low end on ${x.name}.`);
        eq(x, 'low', -3, LOWISH.test(x.name) ? 80 : 150);
        if (LOWISH.test(x.name) && !this.canEq(x)) vol(x, -1.5);
        break;
      }
      case 'CLIP': {
        const hot = this.mixer.filter((m) => m.db > 0.5).sort((a, b) => b.db - a.db).slice(0, 4);
        const x = named ? [named] : hot;
        if (x.length) { this.say(`I'd turn ${listText(x.map((m) => m.name))} down to make headroom.`); x.forEach((m) => vol(m, -Math.min(6, Math.max(2, Math.round(m.db || 0))))); } else this.say('No fader is above 0, so the clipping is probably in the recording or inside a plugin.');
        break;
      }
      case 'SIBILANT':
        if (this.canEq(t)) { this.say(`I can take a little off the top of ${t.name} for now.`); eq(t, 'high', -2, 7000); }
        break;
      case 'EMPTY':
      case 'NARROW': {
        const pair = this.mixer.filter((m) => /double|dbl|harmon|stack|\bbg|ad.?lib/i.test(m.name) && m !== named);
        const hidden = pair.filter((m) => m.muted);
        hidden.forEach((m) => this.suggest({ type: 'mute', track: m.name, on: false }));
        if (named && !LOWISH.test(named.name) && named !== lead) {
          this.say(`I'd spread ${named.name} out.`);
          this.suggest({ type: 'width', track: named.name, width: 30 });
        } else if (pair.length) {
          this.say(`I'd use ${listText(pair.slice(0, 4).map((m) => m.name))} to open up the sides and leave the lead in the middle.`);
          pair.slice(0, 4).forEach((m, i) => this.suggest({ type: 'pan', track: m.name, pan: (i % 2 ? 1 : -1) * (i < 2 ? 45 : 70) }));
        } else if (beat && problem === 'NARROW') {
          this.say('I\'d widen the beat a little and keep the vocal in the middle.');
          this.suggest({ type: 'width', track: beat.name, width: 20 });
        } else this.say('Record a double or two of the hook, then I can pan them out to the sides.');
        break;
      }
      case 'CROWDED': {
        const around = this.mixer.filter((m) => m.index && m !== lead && !LOWISH.test(m.name) && !m.muted && !VOCALISH.test(m.name)).sort((a, b) => b.db - a.db).slice(0, 3);
        if (around.length) { this.say(`I'd make room for the vocal by easing back ${listText(around.map((m) => m.name))}.`); around.forEach((m) => vol(m, -1.5)); }
        break;
      }
      case 'DULL':
        if (!t) break;
        this.say(`I'd add some air to ${t.name}.`);
        eq(t, 'high', 2.5, 10000);
        break;
      case 'WEAK': {
        const hits = named ? [named] : this.mixer.filter((m) => /kick|snare|clap|drum/i.test(m.name)).slice(0, 3);
        if (hits.length) { this.say(`I'd push ${listText(hits.map((m) => m.name))} forward.`); hits.forEach((m) => vol(m, 1.5)); if (this.canEq(named)) eq(named, 'high', 2, 4000); }
        break;
      }
      case 'GENERIC':
        if (this.context.playing && this.bridged.size) { this.listen = this.bridged.has(this.mixer[0]?.name) ? 'mix' : this.whatToHear(); return; }
        this.review(lead, beat);
        return;
      default: // DRY, PITCHY, OFFTIME, NOISE, LATENCY, UNEVEN: advice only
    }
    if (!this.mixer.some((m) => m.index)) this.say('Name your mixer inserts in FL (like "Lead Vox" and "Beat") and I can make the moves too.');
    this.say(FIXES[problem] || '');
  }

  // Look over the faders the way an engineer glances at a board.
  review(lead, beat) {
    const inserts = this.mixer.filter((t) => t.index);
    if (!inserts.length) { this.say('I don\'t see named tracks in the mixer. Name them in FL (like "Lead Vox" and "Beat"), then ask me again.'); return; }
    const notes = [];
    const master = this.mixer[0];
    if (master && Math.abs(master.db) > 0.3) { notes.push('the master fader should sit at 0'); this.suggest({ type: 'volume', track: master.name, db: Math.round(-master.db * 10) / 10 }); }
    const muted = inserts.filter((t) => t.muted).map((t) => t.name);
    if (muted.length) notes.push(`${listText(muted)} ${muted.length > 1 ? 'are' : 'is'} muted, in case you forgot`);
    if (lead) {
      const soft = inserts.filter((t) => t !== lead && BACKING.test(t.name) && !t.muted);
      const loud = soft.filter((t) => t.db > lead.db - 4);
      if (loud.length) { notes.push(`${listText(loud.map((t) => t.name))} should sit under ${lead.name}`); loud.forEach((t) => this.suggest({ type: 'volume', track: t.name, db: Math.round((lead.db - 6 - t.db) * 10) / 10 })); }
      const middle = soft.filter((t) => Math.abs(t.pan || 0) < 10).slice(0, 4);
      if (middle.length) { notes.push(`${listText(middle.map((t) => t.name))} can move off the center`); middle.forEach((t, i) => this.suggest({ type: 'pan', track: t.name, pan: (i % 2 ? 1 : -1) * 40 })); }
      if (beat && beat !== lead && beat.db > lead.db - 1) { notes.push(`${beat.name} is level with the vocal, so I'd ease it back`); this.suggest({ type: 'volume', track: beat.name, db: -2 }); }
      if (this.canEq(lead) && !this.bridged.size) { notes.push(`${lead.name} can lose some mud`); this.eq(lead, 'mid', -2, 300); }
    }
    if (notes.length) this.say(`Looking at your board: ${notes.join('; ')}.`);
    else this.say('Your faders look balanced.');
    this.say(this.bridged.size ? 'That\'s from the faders. Play the song and say "listen to the mix", and I\'ll check the sound too.' : 'I see faders, not sound, so check each one by ear and undo what you don\'t like.');
  }

  // ---- talking ------------------------------------------------------------------

  onQA(topic) { this.say(ANSWERS[topic] || ANSWERS.MIXORDER); }

  onINFO(what, ref) {
    if (what === 'PLUGINS') { this.ask = { plugins: { do: 'list', track: this.where() } }; return; }
    if (what === 'TEMPO') {
      const bpm = Number(this.context.tempo);
      this.say(bpm ? `Your project is at ${bpm} BPM.` : 'I can\'t see the tempo yet. Check that FL is connected.');
    } else if (what === 'LEVEL') {
      const t = this.track(ref);
      if (!t) return;
      const side = Math.abs(t.pan || 0) < 1 ? 'in the center' : `panned ${Math.round(Math.abs(t.pan))}% ${t.pan < 0 ? 'left' : 'right'}`;
      this.say(`${t.name} is at ${t.db > 0 ? '+' : ''}${Math.round((t.db || 0) * 10) / 10} dB, ${side}${t.muted ? ', and muted' : ''}.`);
    } else this.say('Everything I do is listed under "What I changed" at the bottom of this tab. Say "undo" to take the last one back.');
  }

  onCANT(what) {
    if (what === 'HEAR' && this.bridged.size) { this.listen = this.whatToHear(); return; }
    if (what === 'HEAR' && this.context.oldBridge) { this.say(this.context.oldBridge); return; }
    this.say(CANT[what] || CANT.PLUGIN);
  }

  // "How does my vocal sound?", "listen to the mix": which one do they mean?
  whatToHear() {
    if (/\b(mix|song|master|everything|whole|track)\b/i.test(this.text)) return 'mix';
    const said = this.mixer.find((t) => t.index && this.text.toLowerCase().includes(t.name.toLowerCase()));
    if (said) return said.name;
    if (/\b(beat|instrumental)\b/i.test(this.text) && this.beatTrack()) return this.beatTrack().name;
    const lead = this.lead();
    return lead && this.bridged.has(lead.name) ? lead.name : 'mix';
  }

  onLYRICS() { this.ask = { write: readRequest(this.text) }; }

  onWHO() { this.say(WHO); }

  onGREET() { this.say(pick(['Hey. What are we working on?', 'What\'s good. Tell me what you need.', 'I\'m here. Beat, vocals or mix?'])); }

  onTHANKS() { this.say(pick(['Anytime.', 'Got you.', 'Let\'s keep going.'])); }

  onREC() { this.say('That\'s your call, so I never start or stop a take from a guess. Say "go", "stop", "keep it" or "run that back".'); }

  onPLAY() { this.control = 'playbeat'; }

  onUNDO() { this.control = 'undo'; }

  onUNK() { this.say('That one is outside the studio for me. I know recording, mixing and beats. What does the song need?'); }
}
