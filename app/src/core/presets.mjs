// Recording presets: a named Recording Style plus the recording options that go with it.
// Song-specific things (bar numbers, takes, lyrics) are left out so a preset works on any beat.

export const PRESET_OPTION_KEYS = ['preRollBars', 'punchMethod', 'autoContinueSec', 'defaultLineBars'];

export const STARTER_PRESETS = [
  { name: 'Full take', style: 'one-take', options: { preRollBars: 1, punchMethod: 'dropin', autoContinueSec: 0, defaultLineBars: 2 } },
  { name: 'Quick punches', style: 'punch-in', options: { preRollBars: 1, punchMethod: 'dropin', autoContinueSec: 3, defaultLineBars: 2 } },
];

export function cleanName(name) {
  return String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

export function capturePreset(name, style, options) {
  const picked = {};
  for (const key of PRESET_OPTION_KEYS) if (options?.[key] !== undefined) picked[key] = options[key];
  return { name: cleanName(name), style, options: picked };
}

// Save or replace by name (case-insensitive), keeping list order.
export function upsertPreset(list, preset) {
  const out = [...(list || [])];
  const i = out.findIndex((p) => p.name.toLowerCase() === preset.name.toLowerCase());
  if (i >= 0) out[i] = preset;
  else out.push(preset);
  return out;
}

export function removePreset(list, name) {
  return (list || []).filter((p) => p.name.toLowerCase() !== String(name).toLowerCase());
}

export function findPreset(list, name) {
  if (!name) return null;
  return (list || []).find((p) => p.name.toLowerCase() === String(name).toLowerCase()) || null;
}

// True when the current style/options no longer match the preset (shows "edited").
export function presetChanged(preset, style, options) {
  if (!preset) return false;
  if (preset.style !== style) return true;
  return PRESET_OPTION_KEYS.some((k) => preset.options[k] !== undefined && preset.options[k] !== options?.[k]);
}
