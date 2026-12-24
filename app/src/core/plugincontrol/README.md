# Plugin control: use and explain any plugin

Finds the control someone means on a plugin it may never have seen, sets it to a number the plugin itself shows, and explains the plugin with its current settings. Plain JS, offline, no list of plugins to keep up.

| File | Job |
|---|---|
| `kinds.mjs` | What kind of plugin a name is |
| `guide.mjs` | What controls and kinds of plugin do, and starting points for a vocal |
| `knobs.mjs` | `findControl(controls, 'wetness')`, `reading('1.2 kHz')`, `aim(20, readAt)`: name and number matching |
| `rack.mjs` | `Rack`: what is loaded, `find`, `controls`, `turn`, `power`, `explain` |
| `../pluginfix.mjs` | `diagnose({ name, scan, places, system })`: why a plugin doesn't work, and what to do |

## Use it in another app

`Rack` needs two functions that talk to the DAW. For FL Studio they are the orders in `fl-script/` (`getplugins`, `knobs`, `turnknob`, `plugmix`); `adapters/simulator.mjs` shows the smallest version.

```js
import { Rack } from './plugincontrol/rack.mjs';

const rack = new Rack({ list: (name) => fl.list(name), order: (type, fields) => fl.order(type, fields) });
const { plugin, error } = await rack.find({ said: 'autotune', track: 'Lead Vox' });
const controls = await rack.controls(plugin);
const { control } = rack.pick(plugin, controls, 'retune speed');
const { was, now, undo } = await rack.turn(plugin, control, { goal: 20 });
```

`pluginfix.mjs` only looks and suggests. The app carries a fix out (see `fixPlugin` in `main.mjs`), after the person says yes.

## What it can't reach

- Plugins that aren't loaded, and controls a plugin doesn't share with its host (drawing notes in Melodyne, picking a sample in Kontakt, most preset menus).
- An exact number on plugins that share a knob but not its reading. Those can only go up or down.
