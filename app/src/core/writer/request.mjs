// What kind of writing is wanted, read from the sentence itself.
//   "write me a hook about my ex" -> { do: 'write', part: 'Hook', lines: 4, topic: 'my ex', style: 'sing' }

const NUMBERS = { a: 1, one: 1, two: 2, 'a couple': 2, 'a couple of': 2, three: 3, 'a few': 4, some: 4, four: 4, six: 6, eight: 8, ten: 10, twelve: 12, sixteen: 16 };
const PARTS = [
  [/\b(second|2nd) verse\b/, 'Verse 2', 8], [/\b(third|3rd) verse\b/, 'Verse 3', 8],
  [/\bpre[- ]?(hook|chorus)\b/, 'Pre-Hook', 4], [/\b(hook|chorus)\b/, 'Hook', 4], [/\bbridge\b/, 'Bridge', 4],
  [/\bintro\b/, 'Intro', 4], [/\boutro\b/, 'Outro', 4], [/\b(verse|16|sixteen|freestyle|rap)\b/, 'Verse', 8], [/\bpunch ?line\b/, '', 2],
];
const SINGS = new Set(['Hook', 'Pre-Hook', 'Bridge', 'Outro']);

export const AGAIN = /^(nah,? |no,? |ok,? |try |give me |write |do |)(it |)(another( one| version|)|again|a different one|different|something else|a new one|new one|one more|once more|try again)( please| bro|)[.!]?$/i;

export function readRequest(text) {
  const t = String(text).toLowerCase().replace(/[’`]/g, "'").replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim();
  const rhyme = t.match(/\b(?:rhymes?|rhyming|rhyme it) with (?:the word |my line |)["']?([a-z' ]+?)["']?$/) || t.match(/\brhymes? for ["']?([a-z']+)["']?$/);
  if (rhyme) return { do: 'rhyme', word: rhyme[1].trim().split(' ').pop() };

  const part = PARTS.find(([re]) => re.test(t));
  const topic = (t.match(/\b(?:about|on the topic of|dedicated to)\s+(.+)$/) || t.match(/\b(?:bars|lines|lyrics|song|verse|hook|chorus|rap)\s+(?:on|for)\s+(?!the\b|this\b|my (?:song|verse|hook|beat)\b)(.+)$/) || [])[1] || '';
  const wants = /\b(write|give|make|come up with|drop|spit|need|start|finish|continue|help me)\b/.test(t);
  if (/\b(what|idk|don't know what|something) (should i|to|can i) (write|rap|sing|talk|say)\b/.test(t) || (/\b(stuck|writer'?s block|out of ideas|blanking)\b/.test(t) && !topic)) {
    return { do: 'ideas', part: part?.[1] || '' };
  }
  if (/\b(fix|change|rewrite|improve|better)\b/.test(t) && !topic) return { do: 'rewrite', part: part?.[1] || '' };

  const n = t.match(/\b(\d{1,2}|a couple of|a couple|a few|some|one|two|three|four|six|eight|ten|twelve|sixteen)[- ](?:more |rap |)(?:bars?|lines?)\b/);
  let lines = n ? Number(n[1]) || NUMBERS[n[1]] : part?.[2] || (/\blyrics|song\b/.test(t) ? 8 : /\b(bar|line)\b/.test(t) ? 2 : 4);
  if (!n && /\b(16|sixteen)\b/.test(t)) lines = 16;
  lines = Math.min(16, Math.max(2, lines + (lines % 2)));
  return { do: wants || topic ? 'write' : 'ideas', part: part?.[1] || '', lines, topic: topic.trim(), style: /\b(sing|sung|melod|r&b|rnb)/.test(t) || (SINGS.has(part?.[1]) && !/\brap\b/.test(t)) ? 'sing' : 'rap' };
}
