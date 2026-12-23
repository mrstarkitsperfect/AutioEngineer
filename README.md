# AutioEngineer

An AI recording, mixing and mastering engineer that sits on top of the DAW you already own and runs the session with you.

This is prototype build 0.3. It controls **FL Studio 2024, 2025 and 2026** on Windows and macOS.

## What's in this build

- **First-run setup**: pick your DAW from a logo grid (installed DAWs are pre-selected), connect it, done. Change DAW any time in Settings.
- **Overlay**: a round button docked anywhere on screen (glows when armed, pulses red while recording), a mini bar, and a side panel with Session, Takes, Lyrics, Plugins, Mix and Master tabs.
- **Arm-to-record**: arming a mixer insert in FL is the "ok". AutioEngineer shows "Ready when you are" and waits for a clear go.
- **Recording Styles**: **One Take It** (one pass, records until you stop) and **Punch-In** (rolls back a pre-roll and drops in on the line). It never starts the next take on its own; optional auto-continue after N seconds.
- **Takes**: every take is labeled and marked in FL's playlist ("AE T1", "AE T2"...). Redo flags a take; audio is never deleted.
- **Lyrics teleprompter**: paste lyrics, tag bars (`@9`), ad-libs and doubles, tap a line to punch it, and open a full-screen booth view.
- **Engineer tab**: type what you want. Plain commands ("vocal up 2 dB", "punch me in at bar 9 for 2 bars", "run it back from the hook", "make a trap beat in F minor") run right away with no AI. Anything in your own words goes to Claude with your own API key and comes back as a plan that waits for **Do it**. Every move is logged with an Undo.
- **Beat patterns**: writes drum and 808 patterns into empty FL patterns, using the sounds already in your Channel Rack.
- **Plugin scan**: VST3, VST2, CLAP and AAX folders plus FL Studio's own plugin list, each with a status (Works fully / Works (basic) / Not supported / Crashed in test), a plain reason, and a toggle to hide it from AutioEngineer.

The Mix tab holds the vocal chain (Bridge plugin). Master is a placeholder. Spoken commands, automatic mixing, suggested comps and Basic mode for other DAWs come next.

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
  - `src/core/engineer.mjs`: the Engineer (runs moves, keeps the undo log). `commands.mjs` reads plain commands, `actions.mjs` is the list of allowed moves, `beats.mjs` holds the grooves, `brain.mjs` talks to Claude from the main process.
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
