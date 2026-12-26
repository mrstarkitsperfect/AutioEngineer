# Writing lyrics

Autio understands the ask; an open model writes the words; our own code makes them rhyme.
Everything runs on the artist's computer. Nothing written leaves it.

| File | What it does | Runs in |
|---|---|---|
| `request.mjs` | Reads the ask: part, how many lines, topic, sung or rapped, rhyme, ideas | anywhere |
| `sound.mjs` | Rhymes, near rhymes and syllables from `app/models/words/words.txt` | anywhere |
| `writer.mjs` | Writes line by line, tries each line up to 4 times, keeps the best | anywhere, needs a `model` |
| `llama.mjs` | The model, through node-llama-cpp | Node |
| `worker.mjs` | Writer + model in a process of its own | Node or Electron utility process |
| `pen.mjs` | Downloads the model once (resumes, checks the checksum), starts and stops the worker | Node |

## Use it in another app (Barvis)

```js
import { fork } from 'node:child_process';
import { Pen } from './writer/pen.mjs';
import { readRequest } from './writer/request.mjs';

const pen = new Pen({
  dir: '/where/the/model/lives', words: '/path/to/words.txt',
  spawn: (args) => { const c = fork('./writer/worker.mjs', args); c.postMessage = (m) => c.send(m); return c; },
});
pen.rhymes('money');                       // works right away
if (!pen.ready()) await pen.get(console.log); // 2.5 GB, once: ask the person first
await pen.write({ ...readRequest('write me a hook about my ex'), sheet: [] }, console.log); // { ok, lines }
```

Needs the npm package `node-llama-cpp` 3.22.5. In a packed Electron app, keep it outside the asar (`asarUnpack`).

## Why it works this way

Four open models were tried (Qwen3 4B, Qwen3.5 4B, Granite 4.0 Micro, Gemma 4 E2B). Asked for a whole verse, all
of them missed most rhymes. Qwen3 4B wrote the best pictures, so it writes one line at a time and is told which
words rhyme with the line before. If its free tries don't rhyme, the last try can only end on a word from the list.

## Licences

- Model: Qwen3-4B-Instruct-2507, Apache-2.0. Downloaded by the user's app from Hugging Face, not shipped inside ours.
- node-llama-cpp and llama.cpp: MIT. Word sounds: CMU Pronouncing Dictionary, BSD (`app/models/words/LICENSE.txt`).

## Limits

- It gives first drafts. Expect to change words.
- The second line of a pair always rhymes or nearly rhymes; it doesn't count beats or know the melody.
- It can't tell whether a line happens to match an existing song. It's told not to quote, and that isn't a check.
- English only. About 4 GB of free memory. On 4 processor cores with no graphics card a hook takes about 30 seconds.
- It won't start during a take.
