// Keeps the writing model: gets it once, checks it, runs it in its own process, puts it away when idle.
// Node side only. Everything the app needs is on Pen; `spawn` says how to start worker.mjs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Sounds } from './sound.mjs';

// Qwen3 4B Instruct 2507 by Alibaba's Qwen team, Apache-2.0, packed small by Unsloth.
export const MODEL = {
  name: 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
  url: 'https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/a06e946bb6b655725eafa393f4a9745d460374c9/Qwen3-4B-Instruct-2507-Q4_K_M.gguf',
  size: 2497281120,
  sha256: '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597',
};
const NEEDS_FREE = 3.6e9; // memory
const IDLE = 4 * 60 * 1000;

export class Pen {
  // dir: where the model lives. words: words.txt. spawn(args) -> { postMessage, on('message'|'exit'), kill }
  constructor({ dir, words, spawn, fetch = globalThis.fetch, model = MODEL, freeMemory = os.freemem }) {
    Object.assign(this, { dir, words, spawn, fetch, model, freeMemory });
    this.file = path.join(dir, model.name);
    this.jobs = new Map();
    this.n = 0;
  }

  ready() { return fs.existsSync(this.file); }

  // For "what rhymes with money": instant, needs no model.
  rhymes(word) {
    this.sounds ||= new Sounds(fs.readFileSync(this.words, 'utf8'));
    if (!this.sounds.get(word)) return { ok: false, error: `I don't know how "${word}" sounds. Try a word that ends the same way.` };
    const full = this.sounds.rhymes(word, { count: 14, near: false });
    const near = this.sounds.rhymes(word, { count: 40 }).filter((w) => !full.includes(w)).slice(0, 12);
    return { ok: true, full, near };
  }

  // Picks up where a broken download stopped. Only a file with the right checksum is kept.
  async get(onProgress = () => {}) {
    if (this.ready()) return { ok: true };
    if (this.getting) return { ok: false, error: 'It\'s already downloading.' };
    this.getting = true;
    const part = `${this.file}.part`;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
      if (have > this.model.size) { fs.rmSync(part); have = 0; }
      const space = fs.statfsSync(this.dir);
      if (space.bavail * space.bsize < this.model.size - have + 5e8) return { ok: false, error: 'There isn\'t enough room on this drive. The lyric writer needs about 3 GB free.' };
      if (have < this.model.size) {
        const res = await this.fetch(this.model.url, { headers: have ? { range: `bytes=${have}-` } : {} });
        if (!res.ok || !res.body) return { ok: false, error: `The download site answered ${res.status}. Try again in a bit.` };
        if (have && res.status !== 206) have = 0;
        const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
        let told = 0;
        try {
          for await (const chunk of res.body) {
            if (!out.write(chunk)) await new Promise((r, no) => { out.once('drain', r); out.once('error', no); });
            have += chunk.length;
            const now = Math.floor((have / this.model.size) * 100);
            if (now !== told) onProgress(told = now);
          }
        } finally {
          await new Promise((r) => { out.end(r); });
        }
      }
      const hash = crypto.createHash('sha256');
      for await (const chunk of fs.createReadStream(part)) hash.update(chunk);
      if (hash.digest('hex') !== this.model.sha256) {
        if (have >= this.model.size) fs.rmSync(part);
        return { ok: false, error: 'The download didn\'t arrive in one piece. Ask me again and I\'ll carry on.' };
      }
      fs.renameSync(part, this.file);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: `The download stopped: ${err.message}. Ask me again and I'll carry on from there.` };
    } finally {
      this.getting = false;
    }
  }

  start() {
    const child = this.spawn([this.file, this.words]);
    child.on('message', (m) => {
      const job = this.jobs.get(m.id);
      if (!job) return;
      if (m.line) { job.onLine(m.line); return; }
      this.jobs.delete(m.id);
      job.end(m.error ? { ok: false, error: m.error } : { ok: true, ...m.done });
    });
    child.on('exit', () => {
      if (this.child === child) this.child = null;
      for (const job of this.jobs.values()) job.end({ ok: false, error: 'The lyric writer stopped. This computer may be short on memory: close some programs and ask again.' });
      this.jobs.clear();
    });
    return child;
  }

  // Can the engine start here? For the self-test; needs no model.
  async check() {
    const child = this.start();
    const r = await new Promise((end) => { this.jobs.set('check', { end }); child.postMessage({ id: 'check', do: 'check' }); });
    child.kill();
    return r;
  }

  async write(order, onLine = () => {}) {
    if (!this.ready()) return { ok: false, error: 'The lyric writer isn\'t downloaded yet.' };
    if (!this.child && this.freeMemory() < NEEDS_FREE) return { ok: false, error: 'There isn\'t enough free memory to write right now. Close a few programs (a browser is usually the big one) and ask again.' };
    clearTimeout(this.idle);
    this.child ||= this.start();
    this.n += 1;
    const id = this.n;
    const result = await new Promise((end) => {
      this.jobs.set(id, { onLine, end });
      this.child.postMessage({ id, do: order.do === 'ideas' ? 'ideas' : 'write', order });
    });
    if (!this.jobs.size) { this.idle = setTimeout(() => this.close(), IDLE); this.idle.unref?.(); }
    return result;
  }

  stop() { this.child?.postMessage({ do: 'stop' }); }

  close() { clearTimeout(this.idle); this.child?.kill(); this.child = null; }
}
