// The Bridge this build comes with (bridge/CMakeLists.txt). Before 0.3.0 it couldn't send sound.
export const BRIDGE_VERSION = '0.3.0';

export const oldBridge = (b) => `The Bridge on ${b.track || 'your insert'} is an older version${b.version ? ` (${b.version})` : ''} that can't send me sound. Close FL Studio, click Reinstall in the Mix tab, then open FL again.`;

// FL Studio versions AutioEngineer supports: the current release plus the two before it.
// FL Studio 2026 shipped in July 2026 (Image-Line forum, "FL Studio 2026 LATEST RELEASE").
export const FL_SUPPORTED = [
  { major: 26, label: 'FL Studio 2026' },
  { major: 25, label: 'FL Studio 2025' },
  { major: 24, label: 'FL Studio 2024' },
];

export function normalizeMajor(major) {
  const n = Number(major) || 0;
  return n >= 2000 ? n - 2000 : n; // a "2026.x" style number reads as 26
}

export function flSupport(major) {
  const m = normalizeMajor(major);
  const newest = FL_SUPPORTED[0].major;
  const oldest = FL_SUPPORTED[FL_SUPPORTED.length - 1].major;
  const hit = FL_SUPPORTED.find((v) => v.major === m);
  if (hit) return { status: 'supported', label: hit.label, note: 'Supported version' };
  if (!m) return { status: 'unknown', label: 'FL Studio', note: 'Version not reported' };
  if (m > newest) return { status: 'newer', label: `FL Studio ${m >= 24 ? 2000 + m : m}`, note: 'Newer than tested. It should work; tell us if anything breaks.' };
  return {
    status: 'older',
    label: `FL Studio ${m >= 24 ? 2000 + m : m}`,
    note: `Older than supported (${FL_SUPPORTED.map((v) => v.label.replace('FL Studio ', '')).reverse().join(', ')}). Basics may work.`,
  };
}
