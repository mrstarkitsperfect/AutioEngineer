// Settings saved as JSON in the app's user-data folder.
import fs from 'node:fs';
import path from 'node:path';
import { STARTER_PRESETS } from './presets.mjs';

export const DEFAULTS = {
  setupDone: false,
  dawIds: [], // DAWs on file (the picker allows several)
  activeDaw: null,
  simulator: false,
  flUserDataDir: null, // FL's Options > File > User data folder, if we can't find it ourselves // try the overlay without FL Studio
  midiPorts: { toFl: 'AutioEngineer to FL', fromFl: 'AutioEngineer from FL' },
  options: { beatsPerBar: 4, preRollBars: 1, punchMethod: 'dropin', autoContinueSec: 0, defaultLineBars: 2 },
  presets: STARTER_PRESETS, // saved recording setups (see presets.mjs)
  activePreset: null,
  booth: { secondsPerLine: 4, fontScale: 1 },
  disabledPlugins: [],
  windowPos: {}, // per DAW
  session: {},
  lyricsText: '',
  voice: { on: false, deviceId: '', taught: null }, // taught: measurements of the artist's voice, never recordings
};

export class SettingsStore {
  constructor(dir) {
    this.file = path.join(dir, 'settings.json');
    this.data = structuredClone(DEFAULTS);
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = merge(this.data, saved);
    } catch {
      /* first run */
    }
  }

  get() {
    return structuredClone(this.data);
  }

  set(patch) {
    this.data = merge(this.data, patch);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
    return this.get();
  }
}

function merge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base?.[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  }
  return out;
}
