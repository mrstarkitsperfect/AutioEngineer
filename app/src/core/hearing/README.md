# Hearing: what a track sounds like

Measures a few seconds of sound and says what stands out, in plain words, with a suggested move. Plain JS, no model, offline.

| File | Job |
|---|---|
| `measure.mjs` | `measure({ left, right, rate })`: loudness (LUFS), peak, clipping, stereo width and how much sits in each band |
| `opinion.mjs` | `judge(m, 'vocal' or 'mix')`: a list of `{ say, move }`. `balance()` compares the vocal with the song |
| `ears.mjs` | Collects the sound from AutioEngineer's Bridge plugin |

## Use it in another app

```js
import { measure } from './hearing/measure.mjs';
import { judge } from './hearing/opinion.mjs';

const m = measure({ left, right, rate: 48000 }); // Float32Array each
if (m.heard) for (const f of judge(m, 'vocal')) console.log(f.say, f.move);
```

Any source of samples works; only `ears.mjs` needs the Bridge.

## Limits

It is careful on purpose: 12 clean voices gave no false findings, and in turn it misses about half of milder EQ faults. The voice numbers come from computer voices and the mix numbers have not been checked against real songs yet.
