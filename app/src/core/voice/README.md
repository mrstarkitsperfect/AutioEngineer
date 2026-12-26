# Voice: talking to Autio

Listens to a microphone and works out whether the person is **rapping, singing, talking to Autio, or talking to someone else**. Runs on the computer, offline, at no cost per use. Sound is never saved or sent.

| File | Job |
|---|---|
| `hub.mjs` | Main-process side. Owns the worker and picks the microphone source |
| `worker.mjs`, `listener.mjs` | Own thread. Cuts the sound into sentences and says what kind each one is |
| `sound.mjs` | Singing, rapping or talking, from pitch and rhythm. `lesson()` measures one person's own voice |
| `ear.mjs` | Speech to words (Moonshine tiny English, MIT, `models/moonshine-tiny`) |
| `heard.mjs` | Fixes studio words, finds the name, decides who it was for |
| `../../../renderer/voice.mjs`, `mic-worklet.js` | Window side: opens the microphone and hands sentences on |

## Use it in another app

Copy `src/core/voice/`, `models/moonshine-tiny/` and add `onnxruntime-web` (MIT). Any Node 20+ or Electron app:

```js
import { VoiceHub } from './voice/hub.mjs';
import { decide } from './voice/heard.mjs';

const noBridge = { list: () => [], request() {}, constructor: { pickVocal: () => null } };
const hub = new VoiceHub({
  model: '/path/to/models/moonshine-tiny',
  bridges: noBridge, // or AutioEngineer's BridgeLink
  onEvent: (e) => {
    if (e.t !== 'said' || e.raw === null) return; // e.kind: 'talking' | 'rapping' | 'singing'
    const d = decide({ kind: e.kind, raw: e.raw, seconds: e.seconds });
    if (d.do === 'tell') doSomethingWith(d.text); // the name is already taken off
  },
});
await hub.start();
hub.setState({ playing: false, recording: false, tempo: 140 }); // when these change
hub.micSound(float32At16kHz); // as sound comes in
```

- To answer to another name, change `NAME` in `heard.mjs`. The speech model writes unusual names the way they sound, so list those spellings.
- `ear.mjs` alone turns a clip into words: `(await Ear.open(folder)).hear(float32At16kHz)`.
- Packaging with electron-builder: keep only the three `onnxruntime-web/dist` files listed in `app/package.json`.

## Limits

- English only.
- Rapping and fast talking sound alike. The beat playing underneath decides it, until the person teaches it their voice.
- While FL plays through speakers, the mic hears the beat too. Headphones work much better.
- While a take records, it only acts on a short order with the name: "Autio, stop", "cut", "run it back", "keep that", "scrap that".
