// Making sense of the screen: FL says which window is in front and what the mouse is on,
// and the reader says which words are where.

const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const WINDOWS = [
  [/playlist/i, 'The Playlist is where the song is laid out. Patterns, recordings and automation sit on tracks from left to right.'],
  [/piano roll/i, 'The Piano roll is where you draw notes: up is higher, right is later, longer bars hold longer.'],
  [/channel rack/i, 'The Channel Rack holds the sounds in this beat. Each row is a sound, and the lit squares are its hits.'],
  [/mixer/i, 'The Mixer has one strip per sound. The fader is its volume, and the ten slots on the right are its effects, top to bottom.'],
  [/browser/i, 'The Browser is where your samples, presets and recordings are. Drag from it into the song.'],
  [/audio|settings|midi/i, 'These are FL\'s settings. For recording, the audio device should be your interface\'s ASIO driver.'],
  [/plugin manager/i, 'The Plugin Manager is where FL looks for new plugins. "Find installed plugins" does the search.'],
  [/export|render/i, 'This saves the song to a file. WAV 24-bit for release, MP3 for sending to friends, and pick "Full song", not "Pattern".'],
];

// Messages people get stuck on. First match wins.
const MESSAGES = [
  [/(microsoft visual|vcruntime|msvcp|\.dll).*(missing|not found)|side.by.side/i, 'A plugin or program is missing a Windows part. Tell me which plugin you opened, like "fix Serum", and I\'ll find the exact part.'],
  [/(plugin|vst).*(could not|couldn.t|can.?not|unable|failed|not found|missing)|(could not|unable to|failed to) (load|find|open).*(plugin|vst|dll)/i, 'FL couldn\'t load a plugin. Tell me its name, like "fix Serum", and I\'ll find out why.'],
  [/(licen[cs]e|activat|authoriz|sign in|log ?in|ilok|trial|demo|expired|unregistered)/i, 'It wants you to sign in or activate. That part has to be done by you, with the account you bought it on.'],
  [/access violation|has stopped working|not responding|exception/i, 'Something crashed inside FL or a plugin. Save under a new name if FL still lets you, restart it, and tell me which plugin you had open.'],
  [/out of memory|not enough memory/i, 'FL ran out of memory. Close other programs, and set big sample channels to "Keep on disk".'],
  [/asio|audio device|sample rate|buffer|underrun/i, 'It\'s about your audio device. In Options, Audio settings, pick your interface\'s ASIO driver, and match the sample rate to the interface.'],
  [/(save|changes).*(\?|before)|do you want to save/i, 'It\'s asking whether to save your work. Yes keeps what you did.'],
  [/(missing|could not find|can.?t find|locate).*(sample|file|data)|(sample|file)s?.*(missing|not found)/i, 'FL can\'t find a sample the project uses. It was moved or deleted. Put it back, or add its folder under Options, File, "Browser extra search folders".'],
];
const TROUBLE = /error|warning|problem|fail|missing|could ?n.?t|unable|cannot|can.t (find|open|load)|not found|expired|activat|crash|violation|not responding|do you want/i;

// lines: from the reader. fl: { window, plugin, hint } or null.
// -> { say, plugin? }   plugin: the one in front, so the caller can explain it with its real settings
export function explain({ lines, fl }) {
  const near = lines.map((l, i) => ({ l, i })).filter(({ l }) => TROUBLE.test(l.text) && l.text.length > 8);
  const text = near.map(({ i }) => lines.slice(Math.max(0, i - 1), i + 3).map((x) => x.text).join(' ')).join(' ');
  const known = text && MESSAGES.find(([re]) => re.test(text));
  if (known) return { say: `I see this on your screen: "${quote(near[0].l.text)}". ${known[1]}` };
  if (fl?.plugin) return { say: '', plugin: fl.plugin };
  const parts = [];
  if (near.length) parts.push(`I see a message: "${quote(near[0].l.text)}". I don't know that one. Tell me what you did right before it.`);
  const hint = fl?.hint?.replace(/\s+/g, ' ').trim();
  if (hint) parts.push(`Your mouse is on: ${quote(hint)}.`);
  const win = fl?.window && WINDOWS.find(([re]) => re.test(fl.window));
  if (win) parts.push(win[1]);
  else if (fl?.window) parts.push(`The window in front is "${quote(fl.window)}".`);
  if (!parts.length && lines.length) {
    const words = [...lines].sort((a, b) => b.box.h - a.box.h).slice(0, 6).map((l) => l.text);
    parts.push(`I can read words but I'm not sure what this is. The biggest ones say: ${words.map(quote).join(', ')}. What are you trying to do?`);
  }
  if (!parts.length) parts.push('I looked, but I couldn\'t read anything. Bring FL to the front and ask again.');
  return { say: parts.join(' ') };
}

const quote = (s) => (s.length > 120 ? `${s.slice(0, 117)}...` : s);

// Where a word is on the screen. -> { text, box } or null
export function locate(lines, what) {
  const want = String(what).toLowerCase().match(/[a-z0-9]+/g) || [];
  if (!want.length) return null;
  const goal = want.join('');
  let best = null;
  for (const l of lines) {
    for (let i = 0; i < l.words.length; i++) {
      for (let n = 1; n <= Math.min(want.length + 1, l.words.length - i); n++) {
        const run = l.words.slice(i, i + n);
        const got = squash(run.map((w) => w.text).join(''));
        if (!got) continue;
        const miss = distance(got, goal);
        // A label standing alone is more likely the button than the same word in a sentence.
        const score = miss + (l.words.length - n) * 0.15;
        if (miss <= (goal.length > 7 ? 2 : goal.length > 3 ? 1 : 0) && (!best || score < best.score)) best = { score, text: run.map((w) => w.text).join(' '), box: around(run.map((w) => w.box)) };
      }
    }
  }
  return best && { text: best.text, box: best.box };
}

function around(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

export function whereabouts(box, size) {
  const col = (box.x + box.w / 2) / size.width;
  const line = (box.y + box.h / 2) / size.height;
  const up = line < 0.34 ? 'top' : line > 0.66 ? 'bottom' : '';
  const side = col < 0.34 ? 'left' : col > 0.66 ? 'right' : '';
  return up || side ? [up, side].filter(Boolean).join(' ') : 'middle';
}
