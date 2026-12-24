// How words sound: rhymes and syllables. No model needed for any of this.
// Word list: app/models/words/words.txt, common words first, each with its CMU sounds.

const VOWEL = /\d$/;
// Consonants that pass for each other at the end of a rapped line.
const CLOSE = [['P', 'T', 'K'], ['B', 'D', 'G'], ['M', 'N', 'NG'], ['F', 'S', 'TH', 'SH', 'CH'], ['V', 'Z', 'DH', 'ZH', 'JH'], ['L', 'R']];
const family = new Map(CLOSE.flatMap((g, i) => g.map((c) => [c, String(i)])));
// Words nobody wants handed to them as a suggestion.
const NEVER = new Set(['nigger', 'nigga', 'niggers', 'faggot', 'faggots', 'fag', 'retard', 'retarded', 'spic', 'kike', 'chink', 'tranny', 'rape', 'raped', 'rapes', 'rapist', 'coon', 'dyke', 'whore', 'slut', 'sluts', 'cunt']);

const bare = (w) => String(w).toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z']/g, '').replace(/^'+|'+$/g, '');

function endings(sounds) {
  let at = -1;
  sounds.forEach((s, i) => { if (/[12]$/.test(s)) at = i; });
  if (at < 0) at = sounds.findIndex((s) => VOWEL.test(s));
  if (at < 0) return null;
  const tail = sounds.slice(at).map((s) => s.replace(/\d$/, ''));
  // "hands" goes with "man", "lies" with "sky": a small sound tacked on the end gets swallowed.
  const last = tail.length - 1;
  const swallowed = last > 0 && (tail[last] === 'Z' || (last > 1 && ['S', 'T', 'D'].includes(tail[last])));
  const near = (swallowed ? tail.slice(0, -1) : tail).map((s, i) => (i ? family.get(s) || s : s));
  return { full: tail.join(' '), near: near.join(' '), lead: sounds.slice(Math.max(0, at - 1), at).join(' ') };
}

export class Sounds {
  constructor(text) {
    this.words = new Map(); // word -> { rank, syllables, full, near, lead }
    this.byFull = new Map();
    this.byNear = new Map();
    String(text).split('\n').forEach((line, rank) => {
      const [word, ...sounds] = line.trim().split(' ');
      const end = sounds.length && endings(sounds);
      if (!end) return;
      const w = { word, rank, syllables: sounds.filter((s) => VOWEL.test(s)).length, ...end };
      this.words.set(word, w);
      for (const [map, key] of [[this.byFull, w.full], [this.byNear, w.near]]) map.set(key, [...(map.get(key) || []), w]);
    });
  }

  get(word) {
    const w = bare(word);
    // "workin'" and "workin" sound like "working" with the end dropped.
    return this.words.get(w) || (/in$/.test(w) && this.words.get(`${w}g`)) || null;
  }

  syllables(line) {
    let n = 0;
    for (const raw of String(line).split(/[\s—–-]+/)) {
      const w = bare(raw);
      if (!w) continue;
      n += this.get(w)?.syllables || Math.max(1, (w.replace(/e$/, '').match(/[aeiouy]+/g) || []).length);
    }
    return n;
  }

  // 1 a true rhyme, 0.6 a near one, 0 none. The same word again doesn't count.
  rhyme(a, b) {
    const [x, y] = [this.get(a), this.get(b)];
    if (!x || !y || x.word === y.word) return 0;
    if (x.full === y.full) return x.lead === y.lead ? 0.6 : 1;
    return x.near === y.near ? 0.6 : 0;
  }

  // Everyday words that rhyme, best first.
  rhymes(word, { count = 24, common = 9000, near = true } = {}) {
    const w = this.get(word);
    if (!w) return [];
    const ok = (o) => o.rank < common && o.word !== w.word && !NEVER.has(o.word) && !o.word.includes("'");
    const full = (this.byFull.get(w.full) || []).filter(ok).filter((o) => o.lead !== w.lead || o.lead === '');
    const seen = new Set(full);
    const close = near ? (this.byNear.get(w.near) || []).filter(ok).filter((o) => !seen.has(o)) : [];
    return [...full, ...close].slice(0, count).map((o) => o.word);
  }
}

export const lastWord = (line) => bare(String(line).replace(/[([][^)\]]*[)\]]\s*$/, '').trim().split(/[\s—–-]+/).filter((w) => bare(w)).pop() || '');
