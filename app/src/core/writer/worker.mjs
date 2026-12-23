// The lyric writer in its own process, so a heavy model can't slow down or take down the app.
// In: { id, do: 'write' | 'ideas' | 'check', order } or { do: 'stop' }.  Out: { id, line }, { id, done }, { id, error }.
import fs from 'node:fs';
import { engine, openModel } from './llama.mjs';
import { Sounds } from './sound.mjs';
import { Writer } from './writer.mjs';

const [modelFile, wordsFile] = process.argv.slice(2);
const port = process.parentPort || { on: (_e, f) => process.on('message', (data) => f({ data })), postMessage: (m) => process.send(m) };
let writer = null;
let stop = false;
let line = Promise.resolve();

async function job({ id, do: what, order }) {
  try {
    stop = false;
    if (what === 'check') { port.postMessage({ id, done: { device: await engine() } }); return; }
    if (!writer) {
      const model = await openModel(modelFile);
      writer = new Writer({ model, sounds: new Sounds(fs.readFileSync(wordsFile, 'utf8')) });
    }
    const done = what === 'ideas' ? { ideas: await writer.ideas(order) } : await writer.write(order, (text) => port.postMessage({ id, line: text }), () => stop);
    port.postMessage({ id, done });
  } catch (err) {
    port.postMessage({ id, error: err.message || String(err) });
  }
}

port.on('message', ({ data }) => {
  if (data.do === 'stop') stop = true;
  else line = line.then(() => job(data));
});
