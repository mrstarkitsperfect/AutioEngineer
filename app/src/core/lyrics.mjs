// Lyrics sheet: plain text in, lines with optional bar numbers and tags out.
//
//   [Hook]                      -> section header
//   I been up all night (adlib) -> tag "adlib"
//   Say it twice [double]       -> tag "double"
//   @9 First line of verse      -> starts at bar 9

const TAGS = ['adlib', 'double', 'harmony'];

export function parseLyrics(text) {
  const lines = [];
  let section = '';
  for (const raw of String(text || '').split(/\r?\n/)) {
    let t = raw.trim();
    if (!t) continue;
    const header = t.match(/^\[([^\]]+)\]$/);
    if (header && !TAGS.includes(normTag(header[1]))) {
      section = header[1].trim();
      lines.push({ kind: 'section', text: section, section });
      continue;
    }
    let bar = null;
    const at = t.match(/^@(\d+)\s+/);
    if (at) {
      bar = Number(at[1]);
      t = t.slice(at[0].length);
    }
    const tags = [];
    t = t.replace(/[\[(]\s*(ad[- ]?libs?|doubles?|harmony)\s*[\])]/gi, (_, tag) => {
      const n = normTag(tag);
      if (!tags.includes(n)) tags.push(n);
      return '';
    }).replace(/\s{2,}/g, ' ').trim();
    lines.push({ kind: 'line', text: t, bar, tags, section });
  }
  return lines;
}

function normTag(tag) {
  const t = tag.toLowerCase().replace(/[^a-z]/g, '');
  if (t.startsWith('adlib')) return 'adlib';
  if (t.startsWith('double')) return 'double';
  return t;
}

// Turn lines back into text so bar numbers the artist sets are saved with the sheet.
export function serializeLyrics(lines) {
  return lines.map((l) => {
    if (l.kind === 'section') return `[${l.text}]`;
    const tags = (l.tags || []).map((t) => ` [${t}]`).join('');
    return `${l.bar ? `@${l.bar} ` : ''}${l.text}${tags}`;
  }).join('\n');
}

// Punch range for a sung line: from its bar to the next line's bar,
// or `defaultBars` long when the next line has no bar yet.
export function lineRange(lines, index, defaultBars = 2) {
  const line = lines[index];
  if (!line || line.kind !== 'line' || !line.bar) return null;
  for (let i = index + 1; i < lines.length; i++) {
    const next = lines[i];
    if (next.kind === 'line' && next.bar && next.bar > line.bar) return { inBar: line.bar, outBar: next.bar };
  }
  return { inBar: line.bar, outBar: line.bar + defaultBars };
}

// Which line is being sung at `bar` (for the teleprompter's follow mode).
export function lineAtBar(lines, bar) {
  let found = -1;
  lines.forEach((l, i) => {
    if (l.kind === 'line' && l.bar && l.bar <= bar) found = i;
  });
  return found;
}

export function nextLineIndex(lines, index) {
  for (let i = index + 1; i < lines.length; i++) if (lines[i].kind === 'line') return i;
  return -1;
}

export function tagSummary(lines) {
  const out = { adlib: 0, double: 0, harmony: 0 };
  for (const l of lines) for (const t of l.tags || []) out[t] = (out[t] || 0) + 1;
  return out;
}
