// Scores the shipped model on the hand-written requests in dev.txt and test.txt.
//   node brain/eval/score.mjs         what it gets wrong, and the totals
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const parseEval = (text) => text.split('\n').filter((l) => l.includes('=>') && l[0] !== '#').map((l) => {
  const [a, b] = l.split('=>');
  return { text: a.trim(), want: b.trim() };
});

export const asText = ({ moves }) => moves.map((m) => m.map((t) => (typeof t === 'string' ? t : `[${t.said}]`)).join(' ')).join(' ; ');

// Exact match, apart from a leading "my" or "the" inside a track name.
const parts = (s) => (s.replaceAll('{', '[').replaceAll('}', ']').match(/\[[^\]]*\]|\S+/g) || []).map((x) => x.toLowerCase().replace(/^\[|\]$/g, '').replace(/^(the|my|that|this|those) /, ''));
export const sameMeaning = (got, want) => parts(got).join('|') === parts(want).join('|');

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { Autio } = await import('../../app/src/core/autio/autio.mjs');
  const autio = new Autio(fs.readFileSync(new URL('../../app/src/core/autio/autio.bin', import.meta.url)));
  for (const name of process.argv[2] ? [process.argv[2]] : ['dev', 'test', 'test-0.5']) {
    const rows = parseEval(fs.readFileSync(new URL(`${name}.txt`, import.meta.url), 'utf8'));
    let right = 0;
    for (const { text, want } of rows) {
      const got = autio.understand(text);
      if (sameMeaning(asText(got), want)) right += 1;
      else console.log(`${text}\n    want ${want}\n    got  ${asText(got)}  (${got.sure.toFixed(2)})`);
    }
    console.log(`${name}: ${right} of ${rows.length} right`);
  }
}
