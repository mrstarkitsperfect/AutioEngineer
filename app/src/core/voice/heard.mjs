// From what the ear wrote down to what the artist meant: was that said to Autio, and what?

// The speech model has never seen the name, so it writes what it sounds like.
// Any "aw-dee-oh" shape counts: Audio, Artio, Orteo, Othio, Atiyo, Ochio, Otto...
const NAME = '(?:engineer|audi|audie|(?!adios)(?:au|aw|ao|or|ar|a|o|u)(?:tt?|dd?|th|ch)(?:[iey]{0,2}h?)o+h?s?)';
const HEY = '(?:hey|hay|yo|ok|okay|ay|aye|hi|alright|all right|so|um|uh|and|now|please)';
const FRONT = new RegExp(`^(?:${HEY}[\\s,.!-]+){0,3}(?:hey|hay|yo)?${NAME}\\b[\\s,.!?:;-]*`, 'i');
const BACK = new RegExp(`[\\s,.]+(?:${HEY}[\\s,]+)?${NAME}[\\s.!?]*$`, 'i');
const NOT_NAME = new RegExp(`\\b(?:the|my|this|that|your|an|our|some|of|any|with|in)[\\s]+${NAME}[\\s.!?]*$`, 'i');
// "Audio is crackling", "auto tune": the word, not the name.
const AS_WORD = /^(?:audio|auto|engineer)[\s-]*(?:is|was|sounds?|tune|tuned|interface|files?|clips?|quality|track|settings?|driver|keeps|doesn't|isn't|has)\b/i;

const FIXES = [
  [/\b(?:decimals?|deciples?|decibles?|disciples?|the syllables|decibel's|des?i bells?|d\.?b\.?s?)(?=\W|$)/gi, 'decibels'],
  [/\b(?:to|too) (?=decibels\b)/gi, '2 '], [/\bfor (?=decibels\b)/gi, '4 '], [/\b(?:won|one) (?=decibels\b)/gi, '1 '],
  [/\b(up|down|by|like|about) (?:to|too)(?=[.!?]*$)/gi, '$1 2'],
  [/\b(up|down|by) for(?=[.!?]*$)/gi, '$1 4'],
  [/\b(?:add|at|ad|had|and)[\s-]?(?:libs?|lips|limbs|lives)\b/gi, 'ad libs'],
  [/\b(?:(?:8|eight)[\s,-]*(?:0|o|oh|zero|i)|edo|ado)[\s,-]*(?:8|eight)s?\b/gi, '808'],
  [/\b(?:temple|tempel|temper)\b/gi, 'tempo'],
  [/\b(?:hi|high|hot)[\s-]?hats?\b/gi, 'hi hats'],
  [/\b(?:focals?|vocals?|vocalist|vogels?|bokeh|locals?)(?='s\b|\W|$)/gi, (w) => (/s$/i.test(w) ? 'vocals' : 'vocal')],
  [/\b(?:snares|snairs?|snayers?|sneers?)\b/gi, 'snare'],
  [/\b(?:pang|pam|panned) the\b/gi, 'pan the'],
  [/\b(?:moot|newt|meet|mutes) the\b/gi, 'mute the'],
  [/\b(?:so low|solar) the\b/gi, 'solo the'],
  [/\bun[\s-]?mute\b|\bunn?e[au]th(?= the\b)/gi, 'unmute'],
  [/\brunning back$/i, 'run it back'],
  [/\b(?:beet|bead|beats?)(?= (?:up|down|louder|quieter|lower|darker|harder)\b)/gi, 'beat'],
  [/\bpunch (?:me )?(?:and|end|an)\b/gi, 'punch me in'],
  [/\bb\.? ?p\.? ?m\.?(?=\W|$)/gi, 'bpm'],
  [/\b(?:re[\s-]?verb|read verb|river)\b(?= )/gi, 'reverb'],
];

export function repair(text) {
  let t = String(text || '').replace(/[\u2019\u2018]/g, "'").replace(/["\u201c\u201d]/g, '').replace(/\s+/g, ' ').trim();
  for (const [find, put] of FIXES) t = t.replace(find, put);
  return t.replace(/\s+/g, ' ').trim();
}

// -> { named, text } with the name taken off.
export function address(raw) {
  const t = repair(raw);
  if (FRONT.test(t) && !AS_WORD.test(t.replace(new RegExp(`^(?:${HEY}[\\s,.!-]+){0,3}`, 'i'), ''))) return { named: true, text: order(tidy(t.replace(FRONT, ''))) };
  if (BACK.test(t) && !NOT_NAME.test(t)) return { named: true, text: order(tidy(t.replace(BACK, ''))) };
  return { named: false, text: tidy(t) };
}

// Two words the speech model often gets wrong at the start of an order.
const order = (t) => t.replace(/^(?:and|on|an|i'm) do (?=that\b|it\b|the last)/i, 'undo ');

const tidy = (t) => t.replace(/^[\s,.!?;:-]+|[\s,.!?;:-]+$/g, '');

// Speech models fill noise with stock phrases. Never act on those.
const FILLER = /^(?:thank you|thanks|thanks for watching|you|bye|okay|ok|yeah|uh|um|oh|hmm|mm|so|the|i)?$/i;
const looping = (t) => /\b(\w+(?:\s+\w+){0,3})(?:[\s,.]+\1){3,}/i.test(t);
export const isNoise = (t) => FILLER.test(tidy(t)) || looping(t);

const YESNO = /^(?:yes|yeah|yep|yup|do it|go ahead|do that|sure|bet|please do|no|nah|nope|no thanks|never mind|nevermind|leave it|don't)\b/i;
// While a take rolls, only these, and only by name.
const DURING_TAKE = /^(?:stop|cut|stop it|stop the take|stop recording|run (?:that|it) back|keep (?:that|it)|scrap (?:that|it))$/i;

// What to do with one thing that was said.
//   -> { do: 'tell' | 'wake' | 'ignore', why, text }
export function decide({ kind, raw, seconds, recording = false, talking = false, waiting = false }) {
  const { named, text } = address(raw);
  if (!named && isNoise(text)) return { do: 'ignore', why: 'noise', text };
  if (recording) {
    if (named && DURING_TAKE.test(text)) return { do: 'tell', why: 'named', text };
    return { do: 'ignore', why: kind === 'talking' ? 'take' : kind, text };
  }
  if (named) return text ? { do: 'tell', why: 'named', text } : { do: 'wake', why: 'named', text };
  if (kind !== 'talking') return { do: 'ignore', why: kind, text };
  // Just answered a question, or still in the same conversation.
  if (waiting && YESNO.test(text)) return { do: 'tell', why: 'answer', text };
  if (talking && seconds < 8) return { do: 'tell', why: 'conversation', text };
  return { do: 'ignore', why: 'someone', text };
}
