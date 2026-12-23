// The app's side of the Bridge link. The app listens on 127.0.0.1:47810; every
// AutioEngineer Bridge plugin instance (one per DAW insert) connects as a client and
// speaks line-delimited JSON (see bridge/src/plugin/BridgeProcessor.cpp).

import net from 'node:net';

export const BRIDGE_PORT = 47810;

export class BridgeLink {
  constructor({ port = BRIDGE_PORT, host = '127.0.0.1', timeoutMs = 20000 } = {}) {
    this.port = port;
    this.host = host;
    this.timeoutMs = timeoutMs;
    this.bridges = new Map(); // id -> { id, track, host, version, chain, latency, connectedAt }
    this.sockets = new Map(); // id -> socket
    this.pending = new Map(); // req -> { resolve, timer }
    this.listeners = new Set();
    this.onSound = null; // ({ id, point, rate, channels, pcm: Float32Array })
    this.req = 0;
    this.server = null;
    this.error = null;
  }

  on(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit() {
    const list = this.list();
    for (const cb of this.listeners) cb(list);
  }

  list() {
    return [...this.bridges.values()].map((b) => ({ ...b, chain: [...(b.chain || [])] }));
  }

  start() {
    if (this.server) return Promise.resolve(this.server.address()?.port);
    return new Promise((resolve) => {
      this.server = net.createServer((socket) => this.accept(socket));
      this.server.on('error', (err) => {
        this.error = err.code === 'EADDRINUSE' ? `Port ${this.port} is in use (is AutioEngineer already open?)` : err.message;
        resolve(null);
      });
      this.server.listen(this.port, this.host, () => {
        this.error = null;
        resolve(this.server.address().port);
      });
    });
  }

  stop() {
    for (const s of this.sockets.values()) s.destroy();
    this.server?.close();
    this.server = null;
  }

  accept(socket) {
    socket.setEncoding('utf8');
    socket.setNoDelay(true);
    let buffer = '';
    let id = null;
    socket.on('data', (chunk) => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id && msg.id !== id) {
          id = msg.id;
          this.sockets.set(id, socket);
        }
        this.handle(msg);
      }
    });
    const gone = () => {
      if (id && this.sockets.get(id) === socket) {
        this.sockets.delete(id);
        this.bridges.delete(id);
        this.emit();
      }
    };
    socket.on('close', gone);
    socket.on('error', gone);
  }

  handle(msg) {
    if (!msg.id) return;
    const known = this.bridges.get(msg.id) || { id: msg.id, connectedAt: Date.now(), chain: [] };
    if (msg.t === 'hello') {
      this.bridges.set(msg.id, { ...known, track: msg.track || '', host: msg.host || '', version: msg.version || '', latency: msg.latency || 0, sampleRate: msg.sampleRate || 0, hears: Boolean(msg.hears), eq: msg.eq || null, chain: msg.chain || [] });
      this.emit();
    } else if (msg.t === 'chain') {
      this.bridges.set(msg.id, { ...known, chain: msg.chain || [] });
      this.emit();
    } else if (msg.t === 'sound') {
      if (!this.onSound || typeof msg.pcm !== 'string') return;
      const raw = Buffer.from(msg.pcm, 'base64');
      const pcm = new Float32Array(raw.length >> 1);
      for (let i = 0; i < pcm.length; i++) pcm[i] = raw.readInt16LE(i * 2) / 32768;
      this.onSound({ id: msg.id, point: msg.point, rate: msg.rate, channels: msg.channels || 1, pcm });
    } else if (msg.t === 'reply') {
      const p = this.pending.get(msg.req);
      if (p) {
        clearTimeout(p.timer);
        this.pending.delete(msg.req);
        p.resolve(msg);
      }
    }
  }

  // Send an order to one Bridge and wait for its reply.
  request(id, order) {
    const socket = this.sockets.get(id);
    if (!socket) return Promise.resolve({ ok: false, error: 'That Bridge is not connected.' });
    const req = ++this.req;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(req);
        resolve({ ok: false, error: 'The Bridge did not answer. Is FL Studio busy or frozen?' });
      }, this.timeoutMs);
      this.pending.set(req, { resolve, timer });
      socket.write(`${JSON.stringify({ ...order, req })}\n`);
    });
  }

  // Which Bridge is on the vocal track? Prefer one whose track name sounds like vocals.
  static pickVocal(list) {
    if (!list.length) return null;
    return list.find((b) => /vox|vocal|voc\b|lead|mic/i.test(b.track || '')) || list[0];
  }
}
