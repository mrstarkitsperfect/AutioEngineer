// Orders that get an answer. The FL script replies "did|id=..|ok=1|.." to each mixer or
// pattern order, and sends its track and channel lists in numbered parts.

export class Requests {
  constructor({ send, timers = globalThis, timeoutMs = 10000 }) {
    this.send = send;
    this.timers = timers;
    this.timeoutMs = timeoutMs;
    this.n = 0;
    this.waiting = new Map(); // id or list name -> { resolve, reject, timer, parts }
  }

  open(key, start) {
    // Two asks for the same list share one answer.
    const running = this.waiting.get(key);
    if (running) return running.promise;
    const w = {};
    w.promise = new Promise((resolve, reject) => {
      w.resolve = resolve;
      w.reject = reject;
    });
    this.waiting.set(key, w);
    w.timer = this.timers.setTimeout(() => this.fail(key, 'FL Studio did not answer. Check that FL is open and not showing a dialog, then look at FL before trying again.'), this.timeoutMs);
    if (!start()) this.fail(key, 'Not connected to FL Studio.');
    return w.promise;
  }

  take(key) {
    const w = this.waiting.get(key);
    if (w) {
      this.waiting.delete(key);
      this.timers.clearTimeout(w.timer);
    }
    return w;
  }

  fail(key, message) {
    this.take(key)?.reject(new Error(message));
  }

  failAll(message) {
    for (const key of [...this.waiting.keys()]) this.fail(key, message);
  }

  order(type, fields = {}) {
    this.n += 1;
    const id = `r${this.n}`;
    return this.open(id, () => this.send(type, { ...fields, id }));
  }

  list(name) {
    return this.open(name, () => this.send(`get${name}`));
  }

  // Returns true when the message was an answer to something we asked.
  receive(type, fields) {
    if (type === 'did') {
      const w = this.take(fields.id);
      if (!w) return true;
      if (fields.ok === '1') w.resolve(fields);
      else w.reject(new Error(fields.message || 'FL Studio could not do that.'));
      return true;
    }
    if (!LISTS[type]) return false;
    const w = this.waiting.get(type);
    if (!w) return true;
    const part = Number(fields.part);
    if (part === 0) w.parts = [];
    if (!w.parts) return true; // joined halfway through someone else's list
    w.parts[part] = Object.keys(fields).filter((k) => /^i\d+$/.test(k)).sort().map((k) => fields[k]);
    if (w.parts.filter(Boolean).length === Number(fields.parts)) {
      const items = w.parts.flat();
      this.take(type).resolve(items.map(LISTS[type]));
    }
    return true;
  }
}

// "3:0:Vintage Comp": mixer track or channel, slot (-1 in the Channel Rack), name
export function parsePlugin(text) {
  const [index, slot, ...name] = text.split(':');
  return { index: Number(index), slot: Number(slot), name: name.join(':') };
}

// "4:0.15789:4.0 dB:Ratio": number, position, what the plugin shows, name
export function parseKnob(text) {
  const [index, value, shown, ...name] = text.split(':');
  return { index: Number(index), value: Number(value), text: shown.trim(), name: name.join(':') };
}

// "3:-1.5:0.20:0:Lead Vox" (names may hold colons)
export function parseTrack(text) {
  const [index, db, pan, muted, ...name] = text.split(':');
  return { index: Number(index), db: Number(db), pan: Number(pan), muted: muted === '1', name: name.join(':') };
}

export function parseChannel(text) {
  const [index, type, ...name] = text.split(':');
  return { index: Number(index), type: Number(type), name: name.join(':') };
}

const LISTS = { tracks: parseTrack, channels: parseChannel, plugins: parsePlugin };
