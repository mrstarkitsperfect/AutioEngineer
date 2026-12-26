// Every plugin AutioEngineer can reach, and turning their controls.
//   Two ways in: FL's own scripting (anything loaded in FL: VST2, VST3, CLAP, FL's own, instruments)
//   and the AutioEngineer Bridge (VST3 plugins in its chain).
//
//   const rack = new Rack({ list, order, bridges, request });
//   const { plugin } = await rack.find({ said: 'reverb', track: 'Lead Vox' });
//   await rack.turn(plugin, control, { goal: 20 })   -> { was, now, undo }

import { categorize } from './kinds.mjs';
import { CONCEPTS, KINDS } from './guide.mjs';
import { aim, conceptOf, findControl } from './knobs.mjs';

const OURS = /autioengineer/i;
const LAST = 1024; // controls read per plugin. Past this they are bands nobody asks for by name
const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const LEAD = /vox|vocal|voice|\blead\b|\bmic\b/i;

// "SSL bus compressor" and "1176" are both compressors to someone asking for "the compressor".
export function family(name) {
  const kind = categorize(name);
  if (/compressor/i.test(kind)) return 'Compressor';
  if (/^EQ/.test(kind)) return 'EQ';
  return KINDS[kind] ? kind : null;
}

// The control that means "more of it", and which way is more.
const MAIN = { Compressor: ['threshold', -1, 'input'], EQ: null, 'De-esser': ['threshold', -1, 'range'], 'Pitch correction': ['retune', -1, 'mix'], Limiter: ['threshold', -1, 'output'], Reverb: ['mix', 1, 'output'], Delay: ['mix', 1, 'output'], Saturation: ['drive', 1, 'mix'], Gate: ['threshold', 1], Cleanup: ['range', 1, 'mix'], 'Width / doubler': ['range', 1, 'mix'] };

export class Rack {
  // list(name), order(type, fields): the FL script. bridges(), request(id, order): the Bridge.
  constructor({ list, order, bridges = () => [], request = null }) {
    Object.assign(this, { list, order, bridges, request });
    this.last = null; // the plugin used last, for "a bit more"
  }

  // [{ via: 'fl' | 'bridge', name, track, key, ... }]
  async all() {
    const [tracks, channels, loaded] = [await this.list('tracks'), await this.list('channels'), await this.list('plugins').catch(() => [])];
    const out = loaded.filter((p) => !OURS.test(p.name)).map((p) => {
      const home = (p.slot < 0 ? channels : tracks).find((t) => t.index === p.index);
      return { via: 'fl', name: p.name, track: home?.name || '', index: p.index, slot: p.slot, key: `fl:${p.index}:${p.slot}:${p.name}` };
    });
    for (const b of this.bridges()) {
      for (const s of b.chain || []) out.push({ via: 'bridge', name: s.name, track: b.track || '', bridge: b.id, slot: s.slot, off: Boolean(s.bypass), key: `bridge:${b.id}:${s.slot}` });
    }
    return out;
  }

  async controls(plugin) {
    if (plugin.via === 'bridge') {
      const r = await this.ask(plugin, { t: 'params' });
      return r.params.map((p) => ({ index: p.index, name: p.name, value: p.value, text: withUnit(p.text, p.label) }));
    }
    const out = [];
    for (let from = 0; from >= 0 && from < LAST;) {
      const r = await this.order('knobs', { ...this.place(plugin), from });
      for (const k of Object.keys(r).filter((x) => /^k\d+$/.test(x)).sort()) {
        const [index, value, text, ...name] = r[k].split(':');
        out.push({ index: Number(index), value: Number(value), text: text.trim().replace(/^([\d.]+) 1$/, '$1:1'), name: name.join(':') });
      }
      from = Number(r.next);
    }
    return out;
  }

  place(p) { return { index: p.index, slot: p.slot, plugin: p.name }; }

  async ask(p, order) {
    const r = await this.request(p.bridge, { ...order, slot: p.slot });
    if (!r.ok) throw new Error(r.error);
    return r;
  }

  // Which plugin do they mean? said: "the reverb", "Pro-Q", or nothing. control: helps when nothing is said.
  async find({ said = '', track = null, control = '' }) {
    const all = await this.all();
    if (!all.length) return { error: 'I don\'t see any plugins loaded in FL. Load one on a mixer insert first. If there are some, install the FL script again from Settings and restart FL.' };
    const here = track ? all.filter((p) => p.track === track) : [];
    const pool = here.length ? here : all;
    const clean = String(said).toLowerCase().replace(/^(the|my|that|this)\s+/, '').trim();
    let hits = [];
    if (clean) {
      const want = squash(clean);
      hits = pool.filter((p) => squash(p.name) === want);
      if (!hits.length && want.length > 2) hits = pool.filter((p) => squash(p.name).includes(want) || (squash(p.name).length > 3 && want.includes(squash(p.name))));
      const kind = family(clean);
      if (!hits.length && kind) hits = pool.filter((p) => family(p.name) === kind);
      if (!hits.length) return { error: `I don't see ${clean} loaded${here.length ? ` on ${track}` : ' in FL'}. I see: ${names(pool)}.` };
    } else {
      if (this.last && pool.some((p) => p.key === this.last.key)) {
        const p = pool.find((x) => x.key === this.last.key);
        if (!control || findControl(await this.controls(p), control).control) return { plugin: p };
      }
      const concept = conceptOf(control);
      hits = concept ? pool.filter((p) => KINDS[family(p.name)]?.show.includes(concept)) : [];
      if (!hits.length) {
        for (const p of pool.slice(0, 8)) if (findControl(await this.controls(p), control).control) hits.push(p);
      }
      if (!hits.length) return { error: `I don't see a "${control}" control on ${names(pool)}. Which plugin is it on?` };
    }
    if (hits.length > 1) {
      const onLead = hits.filter((p) => LEAD.test(p.track) && !/ad.?lib|double|dbl|harmon|\bbg/i.test(p.track));
      if (onLead.length === 1) hits = onLead;
      else if (this.last && hits.some((p) => p.key === this.last.key)) hits = [this.last];
      else return { error: `Which one: ${hits.slice(0, 5).map((p) => `${p.name}${p.track ? ` on ${p.track}` : ''}`).join(', ')}?` };
    }
    return { plugin: hits[0] };
  }

  // The plugin whose window is in front, as FL's "look" order reports it.
  async inFront(fl) {
    const all = await this.all();
    return all.find((p) => p.via === 'fl' && p.name === fl.plugin && p.index === Number(fl.index) && p.slot === Number(fl.slot)) || all.find((p) => p.name === fl.plugin) || null;
  }

  // The control named, or with nothing named the one that means "more of this plugin".
  // -> { control, sign } or { error }
  pick(plugin, controls, said) {
    if (said) return { sign: 1, ...findControl(controls, said) };
    const main = MAIN[family(plugin.name)];
    if (!main) return { error: `Which control on ${plugin.name}? It has: ${names(controls.slice(0, 40))}.` };
    const first = findControl(controls, main[0]);
    if (first.control) return { control: first.control, sign: main[1] };
    return { sign: 1, ...(main[2] ? findControl(controls, main[2]) : first) };
  }

  // how: { goal } a number the plugin shows, { by } a step, or { value } a position 0-1
  async turn(plugin, control, how) {
    this.last = plugin;
    if (plugin.via === 'fl') {
      const at = { ...this.place(plugin), param: control.index, name: control.name };
      const r = await this.order('turnknob', { ...at, ...how });
      return { was: r.was, now: r.now, from: Number(r.prev), to: Number(r.value), undo: () => this.order('turnknob', { ...at, value: r.prev }) };
    }
    const now = (await this.controls(plugin)).find((c) => c.index === control.index && c.name === control.name);
    if (!now) throw new Error('That plugin\'s controls changed. Try again.');
    let value = how.value ?? now.value + (how.by || 0);
    if ('goal' in how) {
      const label = now.text.replace(/^[-+\d.,\s]*/, '');
      const hit = await aim(how.goal, async (values) => (await this.ask(plugin, { t: 'textAt', index: control.index, values })).texts.map((t) => withUnit(t, label)));
      if (hit.error) throw new Error(hit.error);
      value = hit.value;
    }
    const put = (v) => this.ask(plugin, { t: 'setParam', index: control.index, value: Math.min(1, Math.max(0, v)) });
    await put(value);
    const after = (await this.controls(plugin)).find((c) => c.index === control.index);
    return { was: now.text, now: after.text, from: now.value, to: after.value, undo: () => put(now.value) };
  }

  // On or off. In FL an effect is turned off with its slot's mix knob.
  async power(plugin, on) {
    this.last = plugin;
    if (plugin.via === 'bridge') {
      await this.ask(plugin, { t: 'bypass', on: !on });
      return { changed: plugin.off === on, undo: () => this.ask(plugin, { t: 'bypass', on: plugin.off }) };
    }
    const r = await this.order('plugmix', { ...this.place(plugin), level: on ? 1 : 0 });
    return { changed: r.prev !== r.level, undo: () => this.order('plugmix', { ...this.place(plugin), level: r.prev }) };
  }

  // What it is, how it is set now, and where to start.
  async explain(plugin) {
    this.last = plugin;
    const controls = await this.controls(plugin);
    const kind = KINDS[categorize(plugin.name)] || KINDS[family(plugin.name)];
    const show = (kind?.show || Object.keys(CONCEPTS)).map((k) => ({ k, c: findControl(controls, k).control })).filter((x) => x.c);
    const seen = new Set();
    const lines = show.filter((x) => !seen.has(x.c.index) && seen.add(x.c.index)).slice(0, 5).map(({ k, c }) => `${c.name}${c.text ? ` (${c.text} now)` : ''}: ${CONCEPTS[k].does}.`);
    const other = controls.length && !lines.length ? `Its controls: ${names(controls.slice(0, 40))}.` : '';
    return [
      kind ? `${plugin.name} ${kind.does}.` : `I don't know ${plugin.name} by name, but I can read its controls.`,
      kind ? `${kind.start}.` : '',
      ...lines,
      other,
      controls.length ? 'Tell me what to change, like "set the ' + (lines.length ? show[0].c.name.toLowerCase() : 'mix') + ' lower".' : 'It doesn\'t share any controls, so I can\'t turn them for you. That is up to its maker.',
    ].filter(Boolean).join(' ');
  }
}

function withUnit(text, label) {
  const t = String(text ?? '').trim();
  const l = String(label ?? '').trim();
  return l && /\d$/.test(t) ? `${t} ${l}` : t;
}

function names(list) {
  const all = [...new Set(list.map((x) => x.name.trim()).filter(Boolean))];
  return `${all.slice(0, 8).join(', ')}${all.length > 8 ? ' and more' : ''}`;
}

// About a plugin or kind of plugin that isn't loaded.
export function describeKind(said) {
  const kind = KINDS[categorize(said)] || KINDS[family(said)];
  return kind ? `${said[0].toUpperCase()}${said.slice(1)} ${kind.does}. ${kind.start}.` : null;
}
