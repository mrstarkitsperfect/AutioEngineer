# AutioEngineer

An AI recording, mixing and mastering engineer that sits on top of the DAW you already own and runs the session with you.

This is prototype build 0.5. It controls **FL Studio 2024, 2025 and 2026** on Windows and macOS.

## What's in this build

- **First-run setup**: pick your DAW from a logo grid (installed DAWs are pre-selected), connect it, done. Change DAW any time in Settings.
- **Overlay**: a round button docked anywhere on screen (glows when armed, pulses red while recording), a mini bar, and a side panel with Session, Takes, Lyrics, Plugins, Mix and Master tabs.
- **Arm-to-record**: arming a mixer insert in FL is the "ok". AutioEngineer shows "Ready when you are" and waits for a clear go.
- **Recording Styles**: **One Take It** (one pass, records until you stop) and **Punch-In** (rolls back a pre-roll and drops in on the line). It never starts the next take on its own; optional auto-continue after N seconds.
- **Takes**: every take is labeled and marked in FL's playlist ("AE T1", "AE T2"...). Redo flags a take; audio is never deleted.
- **Lyrics teleprompter**: paste lyrics, tag bars (`@9`), ad-libs and doubles, tap a line to punch it, and open a full-screen booth view.
- **Engineer tab**: say what you want in your own words to **Autio**, our own AI. Clear asks ("turn the beat way down", "punch me in on the second verse") happen right away. Suggestions ("my vocal feels buried", "check my mix") come back as a plan that waits for **Do it**. Every move is logged with an Undo. Autio runs on your computer: no key, no internet, nothing to pay per question. It can never start a take.
- **Talking to Autio**: turn on **Talk to Autio** and speak through the mic you record with (the Bridge on your vocal insert picks it up from FL). Say "Autio" or "engineer" first. It tells rapping, singing, talking to it and talking to someone else apart, and stays out of the way for the rest. The sound stays on your computer and is never saved.
- **Hearing the song**: with the Bridge on a track (or the Master) and the song playing, "listen to my vocal" or "listen to the mix" measures loudness, balance and clipping and offers fixes. The Bridge also has its own EQ, so EQ moves work on FL 21.
- **Your plugins**: "set the retune speed to 20", "less reverb", "how do I use Pro-Q 3". Autio finds the knob on whatever you have loaded, reads what the plugin shows, and logs an Undo. It works with anything that shares its knobs with FL, whatever the maker.
- **Plugins that don't work**: "fix Serum" checks the folder, the file, 32 or 64-bit, missing Windows parts, FL's list and a sandbox test, then offers the fix. It can't repair a maker's own code and doesn't touch licences.
- **Writing lyrics**: "write me a hook about my ex", "what rhymes with money". Drafts are written on your computer by a free model (one 2.5 GB download) and only go on your sheet when you say so.
- **Seeing the screen**: "what does this error mean", "where is the snap menu". It looks only when you ask, reads the picture on your computer, and doesn't keep it.
- **Beat patterns**: 12 styles and 8 moods, varied every time, written into empty FL patterns with the sounds already in your Channel Rack. Then "more hats", "make it darker" or "switch up the 808".
- **Mixer moves**: faders, pan, mute, solo, stereo width, project tempo, and the mixer EQ on FL versions that allow it.
- **Plugin scan**: VST3, VST2, CLAP and AAX folders plus FL Studio's own plugin list, each with a status (Works fully / Works (basic) / Not supported / Crashed in test), a plain reason, and a toggle to hide it from AutioEngineer.

The Mix tab holds the vocal chain (Bridge plugin). Master is a placeholder. Automatic mixing, suggested comps and Basic mode for other DAWs come next.

## How it works

The DAW always records the audio. AutioEngineer only steers.

```
 AutioEngineer app  ──SysEx over virtual MIDI──▶  FL Studio script
 (Electron overlay) ◀──armed tracks, transport──  (fl-script/AutioEngineer)
```

- `fl-script/AutioEngineer/device_AutioEngineer.py`: FL Studio MIDI controller script. Presses FL's play, stop and record, sets the song position and markers, runs punch-in timing, and reports armed inserts, transport, tempo and FL version.
- `app/`: the desktop app (Electron).
  - `src/core/session.mjs`: the recording engine (arm-to-record, Recording Styles, takes).
  - `src/adapters/flstudio.mjs`: the FL Studio adapter. Other DAWs get their own adapter with the same shape.
  - `src/adapters/simulator.mjs`: a pretend FL Studio for trying the app without FL.
  - `src/core/engineer.mjs`: the Engineer (runs moves, keeps the undo log). `commands.mjs` reads plain commands, `actions.mjs` is the list of allowed moves, `beats.mjs` holds the grooves, `autio/` is our own AI.
- `app/src/core/writer/`: lyrics, with [notes on using it in another app](app/src/core/writer/README.md).
- `app/src/core/voice/`: listening, with [notes on using it in another app](app/src/core/voice/README.md).
- `brain/`: how Autio is trained and scored, and how to use it in another app.
  - `src/core/plugins.mjs`: plugin scan and statuses.
  - `src/core/lyrics.mjs`: lyric sheet parsing, punch ranges, follow mode.
  - `renderer/`: the overlay and booth windows.

## Try it

See [docs/TESTING.md](docs/TESTING.md) for setup and step-by-step test cases.

Quick start from source (Node.js 22):

```
cd app
npm install
npm start
```

## Tests

```
python -m unittest discover -s fl-script/tests   # FL script, against a fake FL Studio
cd app && npm test                                # recording engine, adapters, plugin scan, lyrics
```

CI runs both and builds a portable Windows .exe on every pull request.
