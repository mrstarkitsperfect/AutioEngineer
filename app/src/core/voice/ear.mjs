// Speech to words, on this computer. Runs the small English Moonshine model (MIT, see
// models/moonshine-tiny/LICENSE) on onnxruntime's WebAssembly build. Nothing leaves the machine.

import fs from 'node:fs';
import path from 'node:path';

const RATE = 16000;
const [LAYERS, HEADS, DIM] = [6, 8, 36];
const [BEGIN, END] = [1, 2];

export class Ear {
  static async open(folder) {
    const ort = await import('onnxruntime-web');
    ort.env.wasm.numThreads = 1; // leave the other cores to FL Studio
    ort.env.logLevel = 'error';
    const load = (name) => ort.InferenceSession.create(fs.readFileSync(path.join(folder, name)));
    const ear = new Ear();
    ear.ort = ort;
    ear.encoder = await load('encoder.onnx');
    ear.decoder = await load('decoder.onnx');
    ear.words = JSON.parse(fs.readFileSync(path.join(folder, 'words.json'), 'utf8'));
    return ear;
  }

  // audio: Float32Array at 16 kHz.
  async hear(clip) {
    // The model misses lone words like "stop", unless there is some quiet around them.
    const audio = new Float32Array(Math.max(clip.length + RATE * 0.4, RATE * 2));
    audio.set(clip, RATE * 0.2);
    const { Tensor } = this.ort;
    const { last_hidden_state: sound } = await this.encoder.run({ input_values: new Tensor('float32', audio, [1, audio.length]) });
    const memory = {};
    for (let i = 0; i < LAYERS; i++) for (const who of ['decoder', 'encoder']) for (const k of ['key', 'value']) memory[`past_key_values.${i}.${who}.${k}`] = new Tensor('float32', [], [0, HEADS, 1, DIM]);
    const said = [];
    let next = BEGIN;
    const most = Math.ceil((audio.length / RATE) * 6.5); // nobody speaks faster, so more is the model looping
    for (let i = 0; i < most; i++) {
      const out = await this.decoder.run({
        input_ids: new Tensor('int64', BigInt64Array.of(BigInt(next)), [1, 1]),
        encoder_hidden_states: sound,
        use_cache_branch: new Tensor('bool', [i > 0]),
        ...memory,
      });
      const scores = out.logits.data;
      next = 0;
      if (i === 0) scores[END] = -Infinity; // it was called because someone spoke, so there is a first word
      for (let j = 1; j < scores.length; j++) if (scores[j] > scores[next]) next = j;
      if (next === END) break;
      said.push(next);
      for (const name of Object.keys(memory)) if (i === 0 || name.includes('.decoder.')) memory[name] = out[name.replace('past_key_values', 'present')];
    }
    return this.spell(said);
  }

  spell(ids) {
    const bytes = [];
    for (const id of ids) {
      const piece = this.words[id] ?? '';
      const raw = /^<0x([0-9A-F]{2})>$/.exec(piece);
      if (raw) bytes.push(parseInt(raw[1], 16));
      else if (id > 2) bytes.push(...Buffer.from(piece.replaceAll('\u2581', ' ')));
    }
    return Buffer.from(bytes).toString('utf8').trim();
  }
}
