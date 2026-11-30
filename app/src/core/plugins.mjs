// Plugin and library scan.
//
// Reads the standard plugin folders and FL Studio's own plugin database, so the
// list matches what FL actually sees. Each plugin gets one of four statuses:
//   works-full     controllable through the DAW or the Bridge plugin
//   works-basic    loads, but only presets / a few parameters can be set
//   not-supported  no way to use or control it here
//   crashed        failed the sandbox test-load
// The scan alone never claims works-full or crashed: those come from the sandbox
// test-load (plugintest.mjs), which actually loads each VST3 in its own process.

import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export const STATUS = {
  'works-full': 'Works fully',
  'works-basic': 'Works (basic)',
  'not-supported': 'Not supported',
  crashed: 'Crashed in test',
};

export function defaultRoots(platform = process.platform, home = os.homedir(), documents = `${home}/Documents`) {
  if (platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:/Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)';
    const common = process.env.CommonProgramFiles || `${pf}/Common Files`;
    return {
      plugins: [
        { dir: `${common}/VST3`, format: 'vst3' },
        { dir: `${common}/CLAP`, format: 'clap' },
        { dir: `${pf}/VSTPlugins`, format: 'vst2' },
        { dir: `${pf}/Steinberg/VSTPlugins`, format: 'vst2' },
        { dir: `${pf}/Common Files/Steinberg/VST2`, format: 'vst2' },
        { dir: `${pf86}/VSTPlugins`, format: 'vst2' },
        { dir: `${pf86}/Steinberg/VSTPlugins`, format: 'vst2' },
        { dir: `${common}/Avid/Audio/Plug-Ins`, format: 'aax' },
      ],
      flDatabase: [...new Set([documents, `${home}/Documents`])].map((d) => `${d}/Image-Line/FL Studio/Presets/Plugin database/Installed`),
      libraries: [`${documents}/Native Instruments`, `${documents}/Splice`, `${home}/Splice`],
    };
  }
  if (platform === 'darwin') {
    const lib = (p) => [`/Library/Audio/Plug-Ins/${p}`, `${home}/Library/Audio/Plug-Ins/${p}`];
    return {
      plugins: [
        ...lib('VST3').map((dir) => ({ dir, format: 'vst3' })),
        ...lib('Components').map((dir) => ({ dir, format: 'au' })),
        ...lib('CLAP').map((dir) => ({ dir, format: 'clap' })),
        ...lib('VST').map((dir) => ({ dir, format: 'vst2' })),
        { dir: '/Library/Application Support/Avid/Audio/Plug-Ins', format: 'aax' },
      ],
      flDatabase: [`${home}/Documents/Image-Line/FL Studio/Presets/Plugin database/Installed`],
      libraries: [`${home}/Documents/Native Instruments`, `${home}/Splice`, `${home}/Music/Splice`],
    };
  }
  return { plugins: [], flDatabase: [], libraries: [] };
}

const BUNDLE_EXT = { '.vst3': 'vst3', '.clap': 'clap', '.component': 'au', '.vst': 'vst2', '.aaxplugin': 'aax', '.dll': 'vst2' };

// ---- what kind of plugin is it? (a small knowledge base, matched by name) ----

const KNOWN = [
  [/cla-?76|1176|\bfet\b|76 compressor/i, 'Compressor (1176 style)'],
  [/la-?2a|cla-?2a|opto/i, 'Compressor (LA-2A style)'],
  [/ssl|bus comp|glue/i, 'Bus compressor (SSL style)'],
  [/pultec|eqp|puigtec/i, 'EQ (Pultec style)'],
  [/de-?ess|sibil/i, 'De-esser'],
  [/auto-?tune|melodyne|waves tune|graillon|pitcher|newtone|\btune\b/i, 'Pitch correction'],
  [/limiter|maximi[sz]er|\bl[123]\b|pro-l/i, 'Limiter'],
  [/pro-q|\beq\b|equali[sz]er|parametric/i, 'EQ'],
  [/comp|pro-c|dynamics/i, 'Compressor'],
  [/reverb|verb|plate|hall|room|valhalla/i, 'Reverb'],
  [/delay|echo|h-?delay/i, 'Delay'],
  [/satur|tape|decapitator|distort|drive|tube/i, 'Saturation'],
  [/gate|expander/i, 'Gate'],
  [/denois|noise|rx |clarity|voice de/i, 'Cleanup'],
  [/doubler|chorus|width|imager|stereo/i, 'Width / doubler'],
  [/kontakt|serum|omnisphere|sylenth|vital|piano|synth|sampler/i, 'Instrument'],
];

export function categorize(name) {
  for (const [re, cat] of KNOWN) if (re.test(name)) return cat;
  return 'Unknown (will classify by sound later)';
}

export function normalizeName(name) {
  return String(name).toLowerCase().replace(/\.(vst3|clap|component|vst|dll|aaxplugin)$/i, '').replace(/\(.*?\)|x64|64[- ]?bit|_x64/gi, '').replace(/[^a-z0-9]/g, '');
}

// ---- statuses -------------------------------------------------------------

export function classify(p, { daw = 'fl', platform = process.platform } = {}) {
  if (p.format === 'aax') return { status: 'not-supported', reason: 'AAX plugins only load in Pro Tools. FL Studio cannot use this format.' };
  if (p.format === 'au' && platform !== 'darwin') return { status: 'not-supported', reason: 'Audio Units only exist on macOS.' };
  if (p.missing) return { status: 'not-supported', reason: 'FL Studio lists it, but the plugin file is gone. Reinstall it or rescan in FL.' };
  if (p.problem) return { status: 'not-supported', reason: p.problem };
  if (p.stock) return { status: 'works-basic', reason: 'FL Studio stock plugin. Works inside FL; the Bridge can only host VST3 plugins, so AutioEngineer can\'t set its controls directly.' };
  if (p.arch === 'x86') return { status: 'works-basic', reason: '32-bit plugin. FL runs it through its bridge, which can be less stable. A 64-bit version is better.' };
  if (p.format === 'clap' && daw === 'fl') return { status: 'works-basic', reason: 'CLAP plugin. Newer FL Studio versions load CLAP, but the Bridge hosts VST3 only. Use its VST3 version for full control.' };
  if (p.format === 'vst2') return { status: 'works-basic', reason: 'VST2 plugin. Works inside FL, but the Bridge hosts VST3 only. Use its VST3 version for full control.' };
  const seen = p.seenByDaw ? 'FL Studio has this in its plugin list. ' : '';
  return { status: 'works-basic', reason: `${seen}Not tested yet. Click "Test plugins" to load it in a sandbox; if it passes, the Bridge can control it fully.` };
}

// Windows DLL architecture from the PE header: x64, x86, arm64, or null.
export function peArch(buf) {
  if (!buf || buf.length < 64 || buf[0] !== 0x4d || buf[1] !== 0x5a) return null;
  const off = buf.readUInt32LE(0x3c);
  if (off + 6 > buf.length) return 'unknown';
  if (buf.toString('latin1', off, off + 4) !== 'PE\0\0') return null;
  const machine = buf.readUInt16LE(off + 4);
  return { 0x8664: 'x64', 0x14c: 'x86', 0xaa64: 'arm64' }[machine] || 'unknown';
}

// ---- disk walking ---------------------------------------------------------

async function exists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

async function walk(dir, depth, visit) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const ext = path.extname(e.name).toLowerCase();
    if (BUNDLE_EXT[ext]) {
      await visit(full, e, ext);
      continue; // never descend into a plugin bundle
    }
    if (e.isDirectory() && depth > 0) await walk(full, depth - 1, visit);
  }
}

async function inspect(full, entry, ext, rootFormat) {
  const format = ext === '.dll' ? rootFormat : BUNDLE_EXT[ext];
  const item = { name: path.basename(full, ext), format, path: full };
  if (ext === '.dll') {
    if (rootFormat !== 'vst2') return null; // random DLLs inside VST3/CLAP folders
    try {
      const fh = await fsp.open(full, 'r');
      const buf = Buffer.alloc(4096);
      await fh.read(buf, 0, 4096, 0);
      await fh.close();
      const arch = peArch(buf);
      if (!arch) item.problem = 'Not a valid plugin file.';
      else item.arch = arch;
    } catch {
      item.problem = 'Could not read the file (permissions?).';
    }
  } else if (entry.isDirectory() && (format === 'vst3' || format === 'au' || format === 'vst2' || format === 'aax')) {
    if (!(await exists(path.join(full, 'Contents')))) item.problem = 'Plugin bundle looks incomplete (no Contents folder).';
  }
  return item;
}

// FL Studio keeps one .nfo file per plugin it knows. Folder names tell us the
// type (Effects / Generators) and format (Fruity, New, VST, VST3, CLAP...).
export function parseNfo(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

async function readFlDatabase(roots) {
  const items = [];
  for (const root of roots) {
    for (const kind of ['Effects', 'Generators']) {
      const kindDir = path.join(root, kind);
      let formats;
      try {
        formats = await fsp.readdir(kindDir);
      } catch {
        continue;
      }
      for (const fmt of formats) {
        let files;
        try {
          files = await fsp.readdir(path.join(kindDir, fmt));
        } catch {
          continue;
        }
        for (const f of files) {
          if (!f.toLowerCase().endsWith('.nfo')) continue;
          let info = {};
          try {
            info = parseNfo(await fsp.readFile(path.join(kindDir, fmt, f), 'latin1'));
          } catch {
            /* unreadable entry: keep the name only */
          }
          const filePath = Object.entries(info).find(([k, v]) => /file/i.test(k) && /[\\/]/.test(v))?.[1] || null;
          const stock = /^(fruity|new|native)$/i.test(fmt) || /image-line/i.test(filePath || '');
          items.push({ name: f.slice(0, -4), kind: kind === 'Generators' ? 'instrument' : 'effect', flFormat: fmt, filePath, stock });
        }
      }
    }
  }
  return items;
}

export async function scanPlugins({ roots = defaultRoots(), daw = 'fl', platform = process.platform, disabled = [], onProgress = () => {} } = {}) {
  const found = new Map();
  const add = (item) => {
    const key = `${item.format}:${normalizeName(item.name)}`;
    if (!found.has(key)) found.set(key, item);
    return found.get(key);
  };
  const steps = roots.plugins.length + 2;
  let step = 0;
  for (const root of roots.plugins) {
    onProgress({ step: ++step, steps, label: `Scanning ${root.dir}` });
    await walk(root.dir, 4, async (full, entry, ext) => {
      const item = await inspect(full, entry, ext, root.format);
      if (item) add(item);
    });
  }

  onProgress({ step: ++step, steps, label: 'Reading FL Studio plugin database' });
  const fl = await readFlDatabase(roots.flDatabase);
  const byName = new Map([...found.values()].map((p) => [normalizeName(p.name), p]));
  for (const entry of fl) {
    const match = byName.get(normalizeName(entry.name));
    if (match) {
      match.seenByDaw = true;
      match.kind = entry.kind;
      continue;
    }
    const fmt = /vst3/i.test(entry.flFormat) ? 'vst3' : /clap/i.test(entry.flFormat) ? 'clap' : /vst/i.test(entry.flFormat) ? 'vst2' : 'fl';
    const item = add({ name: entry.name, format: fmt, path: entry.filePath, kind: entry.kind, stock: entry.stock, seenByDaw: true });
    if (!entry.stock && entry.filePath && !(await exists(entry.filePath))) item.missing = true;
  }

  onProgress({ step: ++step, steps, label: 'Checking sample and instrument libraries' });
  const libraries = [];
  for (const dir of roots.libraries) if (await exists(dir)) libraries.push({ name: path.basename(dir), path: dir });

  const off = new Set(disabled);
  const plugins = [...found.values()].map((p) => {
    const id = `${p.format}:${normalizeName(p.name)}`;
    return { id, ...p, category: categorize(p.name), ...classify(p, { daw, platform }), disabled: off.has(id) };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const counts = Object.fromEntries(Object.keys(STATUS).map((s) => [s, plugins.filter((p) => p.status === s).length]));
  return { scannedAt: new Date().toISOString(), plugins, libraries, counts, flDatabaseFound: fl.length > 0 };
}
