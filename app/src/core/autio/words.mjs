// Splits a sentence into words and turns each word into letter-group numbers for the model.
// Must match words() and features() in brain/train.py exactly.

const TOKEN = /\d+(?:\.\d+)?|[a-z]+(?:'[a-z]+)*|[^\sa-z0-9]/gu;
const bytes = new TextEncoder();

function fnv(s) {
  let h = 2166136261;
  for (const b of bytes.encode(s)) h = Math.imul(h ^ b, 16777619) >>> 0;
  return h;
}

// Same length in, same length out, so word positions still point into the original text.
// Phones type curly apostrophes; the model learned straight ones.
const plain = (text) => String(text).replace(/[A-Z]/g, (c) => c.toLowerCase()).replace(/[’‘`]/g, "'");

export function words(text, max = 48) {
  return [...plain(text).matchAll(TOKEN)].slice(0, max).map((m) => ({ word: m[0], start: m.index, end: m.index + m[0].length }));
}

export function features(word, buckets, grams) {
  const w = word.replaceAll("'", '');
  const parts = [];
  if (/^\d/.test(w)) {
    parts.push('#num', w.includes('.') ? '#dec' : `#len${w.length}`);
    if (w === '808') parts.push('=808');
  } else {
    const s = [...`<${w}>`];
    parts.push(`=${w}`);
    for (const n of [3, 4]) for (let i = 0; i + n <= s.length; i += 1) parts.push(s.slice(i, i + n).join(''));
  }
  return parts.slice(0, grams).map((p) => 1 + (fnv(p) % (buckets - 1)));
}
