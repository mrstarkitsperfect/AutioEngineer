// Why a plugin doesn't work, and what can be done about it.
//
//   const report = await diagnose({ name: 'serum', scan, places, system });
//   -> { name, found, say, fixes: [{ id, kind, text, ... }] }
//
// It looks at the files the way Windows and FL Studio do: right folder, right kind, whole,
// 64-bit, and every shared Windows part it needs. It can't repair a maker's own code, and it
// never touches licences: a plugin that wants to be activated has to be activated.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { categorize } from './plugincontrol/kinds.mjs';
import { normalizeName, peArch } from './plugins.mjs';

const MS = 'https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist';
const RUNTIMES = [
  { dll: /^(vcruntime140|msvcp140|concrt140|vcomp140|mfc140|vccorlib140)/i, name: 'Microsoft Visual C++ (2015 and newer)', x64: 'https://aka.ms/vc14/vc_redist.x64.exe', x86: 'https://aka.ms/vc14/vc_redist.x86.exe' },
  { dll: /^(msvc[pr]120|mfc120|vcomp120)/i, name: 'Microsoft Visual C++ 2013', x64: 'https://aka.ms/highdpimfc2013x64enu', x86: 'https://aka.ms/highdpimfc2013x86enu' },
  { dll: /^(msvc[pr]110|mfc110|vcomp110)/i, name: 'Microsoft Visual C++ 2012', x64: MS, x86: MS },
  { dll: /^(msvc[pr]100|mfc100|vcomp100)/i, name: 'Microsoft Visual C++ 2010', x64: MS, x86: MS },
];
const RESCAN = 'In FL: Options, Manage plugins, turn on "Verify plugins" and "Rescan previously verified plugins", then click "Find installed plugins".';
const WRAPPER = 'If it opens but glitches, freezes or shows a blank window in FL, click the gear at the top left of its window. Under Troubleshooting turn on "Use fixed size buffers"; under Processing turn off "Allow threaded processing", or turn on "Make bridged".';
const MOVABLE = new Set(['.vst3', '.clap']); // a .dll can't be told from any other program part by its name

// The Windows parts a plugin file asks for by name: ['KERNEL32.dll', 'VCRUNTIME140.dll', ...]
export function peImports(buf) {
  if (!peArch(buf)) return [];
  try {
    const pe = buf.readUInt32LE(0x3c);
    const count = buf.readUInt16LE(pe + 6);
    const opt = pe + 24;
    const plus = buf.readUInt16LE(opt) === 0x20b;
    const dirs = opt + (plus ? 112 : 96);
    const rva = buf.readUInt32LE(dirs + 8);
    if (!rva) return [];
    const table = opt + buf.readUInt16LE(pe + 20);
    const at = (v) => {
      for (let i = 0; i < count; i++) {
        const s = table + i * 40;
        const start = buf.readUInt32LE(s + 12);
        const size = Math.max(buf.readUInt32LE(s + 8), buf.readUInt32LE(s + 16));
        if (v >= start && v < start + size) return v - start + buf.readUInt32LE(s + 20);
      }
      throw new RangeError('outside the file');
    };
    const out = [];
    for (let d = at(rva); out.length < 400; d += 20) {
      const name = buf.readUInt32LE(d + 12);
      if (!name) break;
      const from = at(name);
      out.push(buf.toString('latin1', from, buf.indexOf(0, from)));
    }
    return out;
  } catch {
    return []; // cut short or packed: other checks say so
  }
}

const exists = (p) => fsp.access(p).then(() => true, () => false);

// The program file inside a plugin. A .vst3 is a file, or a folder with one per kind of computer.
export async function binaryOf(file) {
  const st = await fsp.stat(file).catch(() => null);
  if (!st) return null;
  if (st.isFile()) return file;
  for (const dir of ['x86_64-win', 'arm64ec-win', 'x86-win', 'arm64-win']) {
    const inside = await fsp.readdir(path.join(file, 'Contents', dir)).catch(() => []);
    const hit = inside.find((f) => f.toLowerCase().endsWith('.vst3'));
    if (hit) return path.join(file, 'Contents', dir, hit);
  }
  return null;
}

// Plugins by this name lying in folders FL doesn't look in.
async function strays(want, dirs, depth = 3) {
  const out = [];
  const zips = [];
  let looked = 0;
  const visit = async (dir, left) => {
    if (looked > 6000) return;
    const list = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of list) {
      looked += 1;
      const ext = path.extname(e.name).toLowerCase();
      const full = path.join(dir, e.name);
      const same = normalizeName(path.basename(e.name, ext)).includes(want);
      if (MOVABLE.has(ext)) {
        if (same) out.push(full);
      } else if (e.isDirectory()) {
        if (left > 0 && !/^(node_modules|\.|\$|windows$)/i.test(e.name)) await visit(full, left - 1);
      } else if (same && /^\.(zip|rar|7z|exe|msi)$/.test(ext)) zips.push(full);
    }
  };
  for (const d of dirs) await visit(d, depth);
  return { out, zips };
}

export function pick(plugins, said) {
  const want = normalizeName(said);
  if (!want) return [];
  const exact = plugins.filter((p) => normalizeName(p.name) === want);
  if (exact.length) return exact;
  return want.length > 2 ? plugins.filter((p) => normalizeName(p.name).includes(want) || (normalizeName(p.name).length > 4 && want.includes(normalizeName(p.name)))) : [];
}

// scan: a fresh scanPlugins() result (with test results where there are any).
// places: { vst3, clap, stray: [folders to search] }   system: { x64: [folders], x86: [folders] } of shared Windows parts, or null off Windows
// tools: { manager: path to FL's own Plugin Manager or null }
export async function diagnose({ name, scan, places, system = null, tools = {} }) {
  const hits = pick(scan.plugins, name);
  const names = [...new Set(hits.map((p) => p.name))];
  if (names.length > 3) return { name, found: false, fixes: [], say: `Which one: ${names.slice(0, 6).join(', ')}?` };
  const label = names[0] || name;
  const want = normalizeName(label);
  const notes = [];
  const fixes = [];
  const fix = (kind, text, more = {}) => { if (!fixes.some((f) => f.text === text)) fixes.push({ id: `${kind}-${fixes.length}`, kind, text, ...more }); };
  const good = hits.filter((p) => p.status === 'works-full');
  const present = hits.filter((p) => !p.missing);

  if (!present.length) {
    const { out, zips } = await strays(want, places.stray || []);
    if (out.length) {
      const file = out[0];
      const to = path.extname(file).toLowerCase() === '.clap' ? places.clap : places.vst3;
      notes.push(`${path.basename(file)} is in ${path.dirname(file)}, where FL doesn't look.`);
      if (to) {
        fix('copy', `Copy ${path.basename(file)} to ${to}`, { from: file, to: path.join(to, path.basename(file)) });
        notes.push(`After the copy: ${RESCAN}`);
      }
    } else if (zips.length) {
      notes.push(`I only see its download, ${path.basename(zips[0])}, in ${path.dirname(zips[0])}. It was never installed. ${/\.(exe|msi)$/i.test(zips[0]) ? 'Close FL and run it.' : 'Unpack it, then run its installer or tell me to look again.'}`);
      fix('show', `Show ${path.basename(zips[0])}`, { file: zips[0] });
    } else if (hits.length) notes.push(`FL lists ${label}, but its file is gone. Install it again from its maker, then rescan. ${RESCAN}`);
    else notes.push(`I can't find ${label} on this computer, in the usual plugin folders, Downloads or the Desktop. Install it from its maker. If it lives in a special folder, add that folder in FL under Options, Manage plugins, "Plugin search paths".`);
    return { name: label, found: false, say: notes.join(' '), fixes };
  }

  for (const p of present) {
    const kind = p.format.toUpperCase();
    if (p.format === 'aax' || p.format === 'au') { notes.push(`The ${kind} version is for another program, so FL can't use it. Install the VST3 version.`); continue; }
    if (p.stock) continue;
    const bin = p.path && await binaryOf(p.path);
    if (p.path && !bin && (await exists(p.path))) { notes.push(`The ${kind} is missing the part that runs on this kind of computer${p.format === 'vst3' ? ' (it may be the Mac version, or a broken install)' : ''}. Install it again from its maker.`); continue; }
    if (!bin) continue;
    const buf = await fsp.readFile(bin).catch(() => null);
    if (!buf) { notes.push(`Windows won't let me read the ${kind} file. Install it again and choose "Run as administrator".`); continue; }
    const arch = peArch(buf);
    if (system && (!arch || arch === 'unknown')) { notes.push(`The ${kind} file is damaged${buf.length < 4096 ? ' or empty' : ''}. Download it fresh and install it again.`); continue; }
    if (arch === 'x86') notes.push(`The ${kind} is 32-bit. FL runs those through a go-between that can be unstable, and my Bridge can't use it. Get the 64-bit version if its maker has one.`);
    if (arch === 'arm64' && system) notes.push(`The ${kind} is made for ARM computers. Get the normal 64-bit (x64) version.`);
    if (system && (arch === 'x64' || arch === 'x86')) {
      const beside = path.dirname(bin);
      const missing = [];
      for (const dll of peImports(buf)) {
        if (/^(api|ext)-ms-/i.test(dll)) continue;
        const spots = [beside, ...(system[arch] || [])];
        const there = await Promise.all(spots.map((d) => exists(path.join(d, dll))));
        if (!there.some(Boolean)) missing.push(dll);
      }
      const packs = RUNTIMES.filter((r) => missing.some((m) => r.dll.test(m)));
      for (const r of packs) {
        notes.push(`It needs ${r.name}, a free Windows part that isn't on this computer. That alone stops it from loading.`);
        fix('open', `Get ${r.name} from Microsoft`, { url: r[arch] });
      }
      const other = missing.filter((m) => !RUNTIMES.some((r) => r.dll.test(m)));
      if (other.length) notes.push(`It needs ${other.slice(0, 3).join(', ')}, which ${other.length > 1 ? 'aren\'t' : 'isn\'t'} on this computer. That is usually part of its own installer, so install it again${other.some((m) => /pace|ilok/i.test(m)) ? ' along with iLok License Manager' : ''}.`);
    }
    if (p.status === 'crashed') {
      notes.push(`The ${kind} fails my test: ${p.reason}`);
      if (/license|sign-in/i.test(p.reason)) notes.push('Open it in FL by itself and finish signing in or activating. I can\'t do that part for you.');
      else notes.push(`The fault is inside the plugin, so the fix is its maker's newest version${p.test?.version ? ` (you have ${p.test.version})` : ''}.`);
    } else if (p.status === 'not-supported' && !notes.length) notes.push(p.reason);
    if (scan.flDatabaseFound && !p.seenByDaw) {
      notes.push(`FL hasn't picked up the ${kind} yet. ${RESCAN}`);
      if (tools.manager) fix('run', 'Open FL\'s Plugin Manager', { file: tools.manager });
    }
  }

  if (good.length && notes.length) notes.push(`Meanwhile, the ${good[0].format.toUpperCase()} version of ${good[0].name} passed my test, so use that one.`);
  else if (notes.length && present.some((p) => p.status === 'crashed')) {
    const kind = categorize(label);
    const spare = scan.plugins.find((p) => p.category === kind && p.status === 'works-full' && !hits.includes(p) && !/^Unknown/.test(kind));
    if (spare) notes.push(`Until then, ${spare.name} does the same job and works.`);
  }
  if (!notes.length) {
    const tested = present.some((p) => p.status === 'works-full');
    notes.push(`${label} is in the right place${system ? ', whole, 64-bit, and has every Windows part it needs' : ''}${tested ? '. It also loaded and played sound in my test' : ''}. ${WRAPPER}`);
    if (!tested && present.some((p) => p.format === 'vst3')) notes.push('Run "Test plugins" in the Plugins tab to see if it crashes on its own.');
  }
  return { name: label, found: true, say: notes.join(' '), fixes };
}

// Everything that needs attention, worst first, for "which of my plugins are broken?"
export function broken(scan) {
  const bad = scan.plugins.filter((p) => !p.stock && !p.disabled && (p.missing || p.problem || p.status === 'crashed'));
  if (!bad.length) return 'None of your plugins look broken. If one acts up, tell me its name.';
  const list = (label, l) => (l.length ? `${label}: ${l.slice(0, 8).map((p) => p.name).join(', ')}${l.length > 8 ? ` and ${l.length - 8} more` : ''}.` : '');
  return [
    list('Crashed or froze in my test', bad.filter((p) => p.status === 'crashed')),
    list('Listed in FL but the file is gone', bad.filter((p) => p.missing && p.status !== 'crashed')),
    list('Damaged or incomplete', bad.filter((p) => p.problem && !p.missing && p.status !== 'crashed')),
    'Say "fix" and a name, and I\'ll look into it.',
  ].filter(Boolean).join(' ');
}
