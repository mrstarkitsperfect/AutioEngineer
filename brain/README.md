# Autio

AutioEngineer's own AI. It is trained from nothing on sentences written for this project, so there is no outside model inside it, no API key and no cost per question. It runs in plain JavaScript on the artist's computer, with no internet, in a few milliseconds.

It has two halves:

1. **Understanding** (`app/src/core/autio/net.mjs` + `autio.bin`): a small transformer (1.7 million numbers, 1.8 MB) that turns a sentence into a meaning. "turn my vocal up a bit" becomes `VOL [my vocal] UP SMALL`. It points at track names instead of memorizing them, so any name works.
2. **Engineering** (`autio.mjs`, `composer.mjs`, `knowledge.mjs`): decides what to do about that meaning from the faders it can see, writes and changes drum patterns, and answers recording and mixing questions.

## What it is not

It is a specialist, not a chatbot, and it says so when you ask about things outside the studio. The parts that listen, look and write are separate, each with its own notes:

- [Talking to it through the recording mic](../app/src/core/voice/README.md)
- [Hearing the song](../app/src/core/hearing/README.md)
- [Using any plugin](../app/src/core/plugincontrol/README.md), and `app/src/core/pluginfix.mjs` for broken ones
- [Seeing the screen](../app/src/core/screen/README.md)
- [Writing lyrics](../app/src/core/writer/README.md)

## Use it in another app

Copy `app/src/core/autio/` with `writer/request.mjs`, `actions.mjs`, `beats.mjs` and `tracks.mjs` from `app/src/core/` (keep the folder shape). No packages are needed.

```js
import fs from 'node:fs';
import { Autio } from './core/autio/autio.mjs';

const autio = new Autio(fs.readFileSync('./core/autio/autio.bin'));
const answer = autio.ask({
  text: 'my vocal feels buried',
  context: {
    mixer: [{ name: 'Master', db: 0 }, { name: 'Lead Vox', db: 0, pan: 0, muted: false }, { name: 'Beat', db: 0 }], // master first
    armed: ['Lead Vox'],
    tempo: 140,
    canEq: true, // false on FL versions whose scripts can't turn the mixer EQ
  },
  recent: [], // the last mixer actions, so "a bit more" works
  beat: null, // the last beat action, so "more hats" works
});
// { reply: "I'd bring Lead Vox up...", actions: [{ type: 'volume', track: 'Lead Vox', db: 1.5 }, ...], direct: false }
```

From another language, run `node brain/ask.mjs` and send the same request as JSON on stdin.

What to do with the answer:

- `direct: true`: the artist plainly asked for these moves. AutioEngineer runs them right away.
- `direct: false` with actions: suggestions. Show them and wait for a yes.
- `listen`, `plugins`, `screen`, `write`: Autio understood, and the app has to go and do something first: hear a track, look at a plugin, read the screen, or write. `engineer.mjs` shows what each one needs.
- `control`: `undo` or `playbeat`, when that is what they asked for.
- Pass every action through `cleanAction()` in `actions.mjs` first. `describeAction()` puts it in words.
- No action ever records. Keep it that way: only the artist's own go starts a take.

`app/src/core/engineer.mjs` is a full example, and `fl-script/` is the FL Studio side that carries the actions out.

## Train it

```
pip install torch numpy
python brain/train.py 12000        # about 20 minutes on 4 CPU cores, writes autio.bin
node brain/eval/score.mjs          # what the shipped model gets wrong
```

To teach it something new, add sentence patterns to `data.py`, handle the new meaning in `autio.mjs`, and train again. When Autio misreads a real artist, add the sentence to `eval/dev.txt` and a pattern like it to `data.py`.

The shipped model gets 104 of 114 right on `eval/test.txt` and 28 of 30 on `eval/test-0.5.txt` (plugins, screen), requests it never saw in training, and 122 of 124 on `eval/dev.txt`, which was used to improve it.

After adding a few patterns, `python brain/train.py 3500 --more` teaches them on top of the last training in about 6 minutes (needs `brain/autio.pt` from that training).

The two test files are for measuring only. Never tune on it. Sentences in any of these files are blocked from the training data.
