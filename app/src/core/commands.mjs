// Plain-words commands, understood on this computer with no AI and no internet:
// "vocal up 2 dB", "punch me in at bar 9 for 2 bars", "run it back from the hook".
//
// All or nothing: if any part of the sentence isn't understood, parseCommand returns null
// (and the AI gets the whole sentence, if it's set up) instead of doing half of it.

import { findStyle, makeBeat } from './beats.mjs';

const WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, sixteen: 16 };
const NUM = '(\\d+(?:\\.\\d+)?)';
const SECTION = '(hook|chorus|verse(?: \\d+)?|bridge|intro|outro|pre-?hook|pre-?chorus)';

function normalize(input) {
  let t = String(input || '').toLowerCase().replace(/[’`]/g, "'").replace(/[!?]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/\b(please|hey|yo|okay|can you|could you|for me|real quick|just)\b/g, ' ');
  // "one take" is a style name, not a number.
  t = t.replace(/\b([a-z]+)\b(?! take)/g, (w) => (w in WORDS ? String(WORDS[w]) : w));
  return t.replace(/\s+/g, ' ').replace(/^[\s,.]+|[\s,.]+$/g, '');
}

const trackName = (t) => t.replace(/^(the|my|that|this)\s+/, '').replace(/\s+(track|channel|insert|fader|volume|level)$/, '').trim();

const RULES = [
  [/^(?:let's go|lets go|go|record|start recording|roll(?: it)?|hit it|i'm ready|im ready|go again)$/, () => [{ type: 'go' }]],
  [/^(?:stop|cut|stop recording|hold up|hold on)$/, () => [{ type: 'stop' }]],
  [new RegExp(`^(?:run (?:it|that) back|take it|go|record|start)(?: again)? from (?:the )?${SECTION}$`), (m) => [{ type: 'start', section: m[1] }, { type: 'go' }]],
  [/^(?:redo|run (?:it|that) back|again|one more time|1 more time|do (?:it|that) again|redo (?:it|that))$/, () => [{ type: 'redo' }]],
  [/^(?:keep|keep (?:it|that|that one|that 1)|that's the one|that's the 1)$/, () => [{ type: 'keep' }]],
  [/^(?:double(?: it| that)?|stack(?: it| that)?|stack a double|(?:give|get) me a double)$/, () => [{ type: 'double' }]],
  [/^undo(?: (?:it|that|the last (?:one|1|move|thing)))?$/, () => [{ type: 'undo' }]],
  [/^(?:play|run|let me hear|hear) (?:the |that )?(?:pattern|beat pattern|new beat|new pattern)$/, () => [{ type: 'playbeat' }]],

  [/^(?:(?:switch to|use|go to|set) )?(?:one|1) take(?: it)?(?: mode| style)?$/, () => [{ type: 'style', style: 'one-take' }]],
  [/^(?:(?:switch to|use|go to|set) )?punch(?:-| )?in(?:s)?(?: mode| style)?$/, () => [{ type: 'style', style: 'punch-in' }]],
  [new RegExp(`^punch (?:me )?(?:in )?(?:on |at |from )?(?:the )?${SECTION}$`), (m) => [{ type: 'punch', section: m[1] }]],
  [new RegExp(`^(?:punch|punch me|set the punch|set punch)(?: in)?(?: at| from| on| to)? ?bars? ${NUM} ?(?:to|-|through|until) ?(?:bar )?${NUM}$`), (m) => [{ type: 'punch', inBar: +m[1], outBar: +m[2] }]],
  [new RegExp(`^punch(?: me)?(?: in)?(?: at| from| on)? ?bar ${NUM}(?: for ${NUM} bars?)?$`), (m) => [{ type: 'punch', inBar: +m[1], outBar: m[2] ? +m[1] + +m[2] : null }]],
  [new RegExp(`^start(?: (?:me|the take|it))?(?: at| from| on)? ?bar ${NUM}$`), (m) => [{ type: 'start', bar: +m[1] }]],
  [new RegExp(`^(?:set )?(?:the )?pre-?roll(?: to| of)? ${NUM}(?: bars?)?$`), (m) => [{ type: 'preroll', bars: +m[1] }]],
  [new RegExp(`^(?:give me )?(?:a )?${NUM} bars? (?:of )?pre-?roll$`), (m) => [{ type: 'preroll', bars: +m[1] }]],

  [/^(un)?-?mute (.+)$/, (m) => [{ type: 'mute', track: trackName(m[2]), on: !m[1] }]],
  [/^(un)?-?solo (.+)$/, (m) => [{ type: 'solo', track: trackName(m[2]), on: !m[1] }]],
  [new RegExp(`^pan (.+?)(?: to)?(?: the)? (?:${NUM} ?%? )?(?:to the )?(left|right)(?: (?:by )?${NUM} ?%?)?$`), (m) => {
    const amount = +(m[2] || m[4] || 30);
    return [{ type: 'pan', track: trackName(m[1]), pan: m[3] === 'left' ? -amount : amount }];
  }],
  [/^(?:pan|put) (.+?)(?: back)?(?: to| in)?(?: the)? (?:center|middle)$/, (m) => [{ type: 'pan', track: trackName(m[1]), pan: 0 }]],

  [/^(?:give me |i need )?(more|less)(?: of)? (.+?)(?: in (?:the|my) (?:headphones|cans|ears|mix))?$/, (m) => [{ type: 'volume', track: trackName(m[2]), db: m[1] === 'more' ? 2 : -2 }]],
  [new RegExp(`^(?:turn|bring|push|pull) (up|down) (.+?)(?: (?:by )?${NUM} ?(?:db|decibels?)?)?$`), (m) => volume(m[2], m[1], m[3])],
  [new RegExp(`^(?:turn |bring |push |pull |take )?(.+?) (up|down|louder|quieter|lower|higher)(?: (?:by )?(?:a (?:little|bit|touch)|${NUM} ?(?:db|decibels?)?))?$`), (m, t) => volume(m[1], m[2], m[3] || (/ a (little|bit|touch)$/.test(t) ? 1 : null))],
];

function volume(track, word, amount) {
  const down = ['down', 'quieter', 'lower'].includes(word);
  const db = Number(amount) || 2;
  return [{ type: 'volume', track: trackName(track), db: down ? -db : db }];
}

// "make me a trap beat in F minor". Only when the whole request is about a style we know;
// anything richer ("like rain on a window") is for the AI.
function parseBeat(t) {
  const m = t.match(/^(?:make|build|cook|give|create|start|lay down)(?: me)?(?: up)? (?:a |an |some )?(.+?) (?:beat|drums|drum pattern)(?: in ([a-g](?: ?(?:#|b|sharp|flat))?(?: ?(?:minor|major|min|maj|m))?))?$/);
  if (!m) return null;
  const style = findStyle(m[1]);
  const rest = m[1].replace(/boom.?bap|old.?school|90s|jersey(?: club)?|reggaeton|dembow|r ?(?:&|and|n) ?b|drill|house|trap|hard|simple|basic|new/g, '').trim();
  return style && !rest ? [makeBeat(style, { key: m[2] ? m[2].replace(/^./, (c) => c.toUpperCase()) : '' })] : null;
}

function parsePart(t) {
  const beat = parseBeat(t);
  if (beat) return beat;
  for (const [re, make] of RULES) {
    const m = t.match(re);
    if (m) return make(m, t);
  }
  return null;
}

export function parseCommand(input) {
  const t = normalize(input);
  if (!t || t.length > 200) return null;
  const whole = parseBeat(t);
  if (whole) return whole;
  const parts = t.split(/\s*(?:,|;|\.(?=\s|$)|\band then\b|\bthen\b|\band\b)\s*/).filter(Boolean);
  const out = [];
  let verb = '';
  for (const part of parts) {
    // "mute the kick and the snare": carry the verb over to a bare track name.
    const bare = verb && part.split(' ').length <= 3 && !parsePart(part);
    const got = parsePart(bare ? `${verb} ${part}` : part);
    if (!got) return null;
    verb = (bare ? verb : part.match(/^(un)?-?(mute|solo)\b/)?.[0]) || '';
    out.push(...got);
  }
  // A go only makes sense as the last thing said; everything before it is set-up.
  const goAt = out.findIndex((a) => a.type === 'go' || a.type === 'redo');
  if (goAt >= 0 && goAt !== out.length - 1) return null;
  return out;
}

export const EXAMPLES = ['Vocal up 2 dB', 'Punch me in at bar 9 for 2 bars', 'Mute the ad-libs', 'Make a trap beat in F minor'];
