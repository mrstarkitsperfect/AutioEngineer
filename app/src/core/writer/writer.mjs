// Writes lyrics one line at a time with an open model, and makes them rhyme.
// Small models paint good pictures but can't rhyme. So the model writes a line, we look up what
// rhymes with it, and the partner line is only allowed to end on one of those words.
//
// `model` is { start(system), say(text, { finish, maxTokens }): Promise<string>, mark(), back(mark) }
// so this file has no idea which engine or app it runs in.
import { lastWord } from './sound.mjs';

const TIRED = /\b(chas(e|ing) (my |the |)dreams?|hustle and grind|rise from the ashes|against all odds|reach(ing)? for the stars|heart of gold|never give up|sky'?s the limit|weather the storm|light at the end|pave the way|through thick and thin|stand tall|neon|whisper(s|ed|ing)?|echo(es|ed|ing)?|tapestry|symphony)\b/i;
// A line that stops on one of these is half a line, and ", thing" at the end is a rhyme glued on.
const HANGS = new Set('a an the and or but of from in at to for with by as my your his her their our its is was are were that than just if so because into onto'.split(' '));
const GLUED = /[,;:]\s*(just |no |the |a )?[a-z']+[.!?]?$/i;
const NOT_A_LINE = /^(line \d|here('s| is| are)|sure|okay|ok[,.]|user|assistant|note)/i;

const SYSTEM = {
  rap: 'You are a rapper writing with a friend, line by line. You talk plain and real: everyday spoken words, contractions, one clear picture or fact in each line, things you can see, hold, smell or count. You stay on one story and each line moves it forward. No cliches, no big abstract words, no lines from existing songs. Answer with only the next line.',
  sing: 'You are a singer writing with a friend, line by line. The words are simple, spoken and honest, easy to sing and easy to remember, like something you would really say to that person. You stay on one feeling and each line adds to it. No cliches, no big abstract words, no lines from existing songs. Answer with only the next line.',
};

export const tidy = (raw) => String(raw).split('\n').map((l) => l.trim()).filter(Boolean)[0]
  ?.replace(/^["'“*\-\d.)\s]+(?=[A-Za-z(])/, '').replace(/["”*]+$/, '').replace(/\s*[.,;:—–-]+$/, '').replace(/[“”]/g, '"').replace(/’/g, "'").trim() || '';

export class Writer {
  constructor({ model, sounds, tries = 4 }) {
    this.model = model;
    this.sounds = sounds;
    this.tries = tries;
  }

  // How good a candidate line is. Below 0 means don't use it.
  score(line, { before, partner, target }) {
    if (!line || NOT_A_LINE.test(line) || line.split(' ').length < 3 || /[^\x20-\x7e]/.test(line)) return -1;
    const low = line.toLowerCase();
    if (before.some((l) => l.toLowerCase() === low)) return -1;
    const syll = this.sounds.syllables(line);
    if (syll < 4 || syll > 17) return -1;
    let s = 1 - Math.min(1, Math.abs(syll - target) / 8);
    if (TIRED.test(line)) s -= 0.9;
    const end = lastWord(line);
    if (HANGS.has(end)) return -1;
    if (GLUED.test(line)) s -= 0.6;
    if (partner) s += this.sounds.rhyme(lastWord(partner), end);
    else if (this.sounds.rhymes(end, { count: 8 }).length < 6) s -= 0.6; // nothing to rhyme it with next
    if (before.some((l) => lastWord(l) === end)) s -= 0.5;
    const said = new Set(before.flatMap((l) => l.toLowerCase().match(/[a-z']{5,}/g) || []));
    const words = low.match(/[a-z']{5,}/g) || [];
    if (words.length) s -= 0.4 * (words.filter((w) => said.has(w)).length / words.length);
    if (before.some((l) => l.toLowerCase().split(' ').slice(0, 2).join(' ') === low.split(' ').slice(0, 2).join(' '))) s -= 0.25;
    return s;
  }

  // One line, best of a few tries. Leaves the conversation holding the line that was kept.
  async line(ask, opts) {
    const mark = await this.model.mark();
    let best = null;
    for (let i = 0; i < this.tries; i++) {
      await this.model.back(mark);
      // Free tries read better. Holding the model to a rhyme is the fallback, on the last try.
      const finish = i === this.tries - 1 && !(best && opts.partner && this.sounds.rhyme(lastWord(opts.partner), lastWord(best.line))) ? opts.finish : null;
      const line = tidy(await this.model.say(ask, { finish, maxTokens: 36 }));
      const s = this.score(line, opts);
      if (s >= 0 && (!best || s > best.s)) best = { line, s };
      if (best && best.s > (opts.partner ? 1.75 : 0.85)) break;
    }
    if (!best) throw new Error('The writer came back with nothing usable. Ask me again, maybe with a clearer topic.');
    await this.model.back(mark, { ask, answer: best.line });
    return best.line;
  }

  // { part, lines, topic, style, sheet } -> { lines }. onLine(line, n) fires as each one lands.
  async write({ part = '', lines: count = 4, topic = '', style = 'rap', sheet = [] }, onLine = () => {}, stopped = () => false) {
    const target = style === 'sing' ? 8 : 11;
    const what = `${part ? `the ${part.toLowerCase()}` : `${count} lines`} of a ${style === 'sing' ? 'song' : 'rap'}`;
    const so_far = sheet.slice(-12).join('\n');
    await this.model.start(SYSTEM[style] || SYSTEM.rap);
    const out = [];
    for (let i = 0; i < count; i++) {
      if (stopped()) break;
      const second = i % 2 === 1;
      let ask = i === 0
        ? `We're writing ${what}${topic ? ` about ${topic}` : ''}.${so_far ? ` This is what I have already, keep the same story and voice but don't repeat it:\n${so_far}\n\n` : ' '}Give me the first line, about ${target} syllables.`
        : `Next line, about ${target} syllables.${i === count - 1 ? ' This is the last one, so make it land.' : ''}`;
      let finish = null;
      if (second) {
        const used = new Set(out.map(lastWord));
        finish = this.sounds.rhymes(lastWord(out[i - 1]), { count: 40 }).filter((w) => !used.has(w) && !HANGS.has(w)).slice(0, 24);
        if (finish.length) ask += ` It has to rhyme, so end it on one of these words, whichever makes the most sense: ${finish.join(', ')}.`;
        else finish = null;
      } else if (i) ask += ' Start a new rhyme.';
      const line = await this.line(ask, { before: [...sheet, ...out], partner: second ? out[i - 1] : null, target, finish });
      out.push(line);
      onLine(line, out.length);
    }
    return { lines: out };
  }

  // Three things to write about, taken from what's on the sheet when there is something.
  async ideas({ sheet = [] }) {
    await this.model.start('You help a rapper and singer find something true to write about. You are plain, short and specific.');
    const raw = await this.model.say(`${sheet.length ? `This is my song so far:\n${sheet.slice(-12).join('\n')}\n\nGive me 3 different directions for the next part.` : 'I have no idea what to write about. Give me 3 different things from everyday life a song could be about.'} One short sentence each, as a question about my own life I can answer. No intro, no numbering, one per line.`, { maxTokens: 120 });
    return raw.split('\n').map((l) => l.replace(/^[\s\-*\d.)"]+/, '').replace(/[*"]+/g, '').trim()).filter((l) => l.length > 10).slice(0, 3);
  }
}
