// Drum and 808 patterns for FL's step sequencer: 16 steps, one bar per pattern.
// These are starting grooves written for this app, not copies of anyone's song.

// Which Channel Rack channel plays which part, by name. First match wins, so the
// 808 row comes last: "808 Kick" is a kick and "808 HiHat" is a hat.
export const ROLES = {
  openhat: { label: 'open hat', match: /open.?hat|hat.?open|\bohh?\b/i },
  hat: { label: 'hat', match: /hat|\bhh\b|\bchh?\b/i },
  kick: { label: 'kick', match: /kick|\bkik\b|\bbd\b/i },
  snare: { label: 'snare', match: /snare|\bsnr\b|\bsd\b/i, stand: 'clap' },
  clap: { label: 'clap', match: /clap|\bclp\b/i, stand: 'snare' },
  perc: { label: 'perc', match: /perc|rim|tom\b|shaker|conga|bongo|cowbell/i },
  bass: { label: '808 or bass', match: /808|bass|\bsub\b/i },
};

const PLAYABLE = new Set([0, 1, 2]); // sampler, hybrid, generator plugin (not audio or automation clips)

export function roleOf(name) {
  for (const [role, r] of Object.entries(ROLES)) if (r.match.test(name)) return role;
  return null;
}

// { map: {kick: channel, ...}, missing: ['perc'] } for the roles a beat needs.
export function mapRoles(channels, roles) {
  const found = {};
  for (const c of channels) {
    const role = PLAYABLE.has(c.type) ? roleOf(c.name) : null;
    if (role && !found[role]) found[role] = c;
  }
  const map = {};
  const missing = [];
  for (const role of roles) {
    const stand = ROLES[role].stand;
    // A clap can stand in for a missing snare, unless the beat already uses the clap itself.
    const channel = found[role] || (stand && !roles.includes(stand) ? found[stand] : null);
    if (channel) map[role] = channel;
    else missing.push(role);
  }
  return { map, missing };
}

// "X" = hard, "x" = normal, "o" = soft, "." = rest. Bass: semitones from the key per hit.
const STYLES = {
  trap: {
    label: 'Trap', bpm: 140,
    hook: { kick: 'X.....x...x.....', clap: '........X.......', hat: 'x.x.x.xxx.x.xxxx', openhat: '..............o.', bass: ['X.....x...x.....', [0, 0, 3]] },
    verse: { kick: 'X.........x.....', clap: '........X.......', hat: 'x.x.x.x.x.x.x.xx', bass: ['X.........x.....', [0, -2]] },
  },
  drill: {
    label: 'Drill', bpm: 142,
    hook: { kick: 'X.....x...x..x..', snare: '......o.X.....x.', hat: 'x..x..x.x..x..x.', perc: '...o.......o....', bass: ['X.....x...x..x..', [0, 0, 3, -2]] },
    verse: { kick: 'X.........x.....', snare: '........X.....x.', hat: 'x..x..x.x..x..x.', bass: ['X.........x.....', [0, 3]] },
  },
  boombap: {
    label: 'Boom bap', bpm: 90,
    hook: { kick: 'X......x..X.....', snare: '....X.......X..o', hat: 'x.o.x.o.x.o.x.o.', openhat: '..............x.', bass: ['X......x..X.....', [0, 0, -2]] },
    verse: { kick: 'X.........X.....', snare: '....X.......X...', hat: 'x.o.x.o.x.o.x.o.', bass: ['X.........X.....', [0, -5]] },
  },
  rnb: {
    label: 'R&B', bpm: 72,
    hook: { kick: 'X..x......X.....', clap: '....X.......X...', hat: 'x.xxx.x.x.xxx.x.', perc: '.......o......o.', bass: ['X..x......X.....', [0, 0, -4]] },
    verse: { kick: 'X.........x.....', clap: '....X.......X...', hat: 'x...x...x...x...', bass: ['X.........x.....', [0, -2]] },
  },
  jersey: {
    label: 'Jersey club', bpm: 140,
    hook: { kick: 'X...X...X..X..X.', clap: '....x..x....x...', hat: '..x...x...x...x.', bass: ['X...X...X..X..X.', [0, 0, 0, 3, -2]] },
    verse: { kick: 'X...X...X..X..X.', clap: '....x.......x...', bass: ['X.......X.......', [0, -2]] },
  },
  house: {
    label: 'House', bpm: 124,
    hook: { kick: 'X...X...X...X...', clap: '....X.......X...', hat: 'o.o.o.o.o.o.o.o.', openhat: '..x...x...x...x.', bass: ['..x..x....x..x..', [0, 0, 3, -2]] },
    verse: { kick: 'X...X...X...X...', openhat: '..x...x...x...x.', bass: ['..x.......x.....', [0, 0]] },
  },
  reggaeton: {
    label: 'Reggaeton', bpm: 95,
    hook: { kick: 'X...X...X...X...', snare: '...x..x....x..x.', hat: 'x.x.x.x.x.x.x.x.', bass: ['X..x..x.X..x..x.', [0, 0, 0, -2, -2, 0]] },
    verse: { kick: 'X.......X.......', snare: '...x..x....x..x.', bass: ['X.......X.......', [0, -2]] },
  },
  afro: {
    label: 'Afrobeats', bpm: 105,
    hook: { kick: 'X.....x.X.....x.', snare: '...x..x....x..o.', hat: 'x.xxx.x.x.xxx.x.', perc: '..o..o.o..o..o.o', bass: ['X..x....X..x..x.', [0, 0, -2, -2, 3]] },
    verse: { kick: 'X.......X.....x.', snare: '...x..x....x....', hat: 'x.x.x.x.x.x.x.x.', bass: ['X..x....X.......', [0, 0, -2]] },
  },
  phonk: {
    label: 'Phonk', bpm: 130,
    hook: { kick: 'X..x..X...x..x..', clap: '....X.......X...', hat: 'x.x.x.x.x.x.x.xx', perc: 'X..x..x.x..x..x.', bass: ['X..x..X...x..x..', [0, 0, 3, 1, -2]] },
    verse: { kick: 'X.....X...x.....', clap: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.', bass: ['X.....X...x.....', [0, 0, 1]] },
  },
  lofi: {
    label: 'Lo-fi', bpm: 80,
    hook: { kick: 'X......xX.......', snare: '....x..o....x...', hat: 'o.x.o.x.o.x.o.xo', bass: ['x......xx.......', [0, -2, -4]] },
    verse: { kick: 'X.......x.......', snare: '....x.......x...', hat: 'o...o...o...o...', bass: ['x.......x.......', [0, -4]] },
  },
  westcoast: {
    label: 'West Coast', bpm: 94,
    hook: { kick: 'X..x..x.X..x....', clap: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.', perc: '..o...o...o...oo', bass: ['X..x..x.X..x..x.', [0, 0, 3, 5, 3, 0]] },
    verse: { kick: 'X..x....X.......', clap: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.', bass: ['X..x....X..x....', [0, 0, 3, 0]] },
  },
  plugg: {
    label: 'Plugg', bpm: 150,
    hook: { kick: 'X.....x....x..x.', clap: '........X.......', hat: 'x.x.x.x.xxx.x.x.', perc: '...o..o....o....', openhat: '......o.......o.', bass: ['X.....x....x..x.', [0, 0, 5, 3]] },
    verse: { kick: 'X..........x....', clap: '........X.......', hat: 'x.x.x.x.x.x.x.x.', bass: ['X..........x....', [0, -2]] },
  },
};

const STYLE_WORDS = [
  ['boombap', /boom.?bap|old.?school|\b90s\b/i],
  ['jersey', /jersey/i],
  ['reggaeton', /reggaet|dembow|perreo/i],
  ['rnb', /r\s?(&|and|n)\s?b\b|\bslow jam/i],
  ['drill', /drill/i],
  ['house', /\bhouse\b/i],
  ['trap', /trap/i],
];

export const BEAT_STYLES = Object.values(STYLES).map((s) => s.label);
export const findStyle = (words) => STYLE_WORDS.find(([, re]) => re.test(words))?.[0] || null;

const NOTES = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

// "F# minor" -> the root as a MIDI note close to 60, where FL plays a sample at its own pitch.
export function rootNote(key) {
  const m = String(key || '').trim().match(/^([a-g])\s*(#|b|sharp|flat)?/i);
  if (!m) return 60;
  const shift = !m[2] ? 0 : /#|sharp/i.test(m[2]) ? 1 : -1;
  const pc = (NOTES[m[1].toLowerCase()] + shift + 12) % 12;
  return pc > 6 ? 48 + pc : 60 + pc;
}

const VELOCITY = { X: 118, x: 98, o: 68 };

function row(role, line, notes, root) {
  let n = 0;
  const hits = [];
  [...line].forEach((ch, step) => {
    if (!VELOCITY[ch]) return;
    // Lift hats on the beat a little so they don't sound like a machine gun.
    const velocity = role === 'hat' && ch === 'x' && step % 4 ? 84 : VELOCITY[ch];
    hits.push({ step, velocity, note: notes ? root + notes[n % notes.length] : null });
    n += 1;
  });
  return { role, hits };
}

// A ready-made beat action: a hook pattern and a lighter verse pattern.
export function makeBeat(styleId, { key = '' } = {}) {
  const style = STYLES[styleId] || STYLES.trap;
  const root = rootNote(key);
  const pattern = (name, parts) => ({
    name,
    rows: Object.entries(parts).map(([role, p]) => (Array.isArray(p) ? row(role, p[0], p[1], root) : row(role, p, null, root))),
  });
  return {
    type: 'beat', name: style.label, bpm: style.bpm, key,
    patterns: [pattern('Hook', style.hook), pattern('Verse', style.verse)],
  };
}
