// Wire format shared with fl-script/AutioEngineer/device_AutioEngineer.py
// SysEx: F0 7D 41 45 <ascii "type|key=value|..."> F7

export const HEADER = [0xf0, 0x7d, 0x41, 0x45];
export const FOOTER = 0xf7;

export function clean(value) {
  let out = '';
  for (const ch of String(value)) {
    const code = ch.codePointAt(0);
    if ('|=;,'.includes(ch)) out += ' ';
    else if (code >= 32 && code < 127) out += ch;
    else out += '?';
  }
  return out;
}

export function encode(type, fields = {}) {
  const parts = [clean(type)];
  for (const key of Object.keys(fields).sort()) {
    const v = fields[key];
    if (v === undefined || v === null) continue;
    parts.push(`${clean(key)}=${clean(v)}`);
  }
  return parts.join('|');
}

export function decode(text) {
  const parts = text.split('|');
  const fields = {};
  for (const part of parts.slice(1)) {
    const i = part.indexOf('=');
    if (i > 0) fields[part.slice(0, i)] = part.slice(i + 1);
  }
  return { type: parts[0], fields };
}

export function toSysex(type, fields) {
  const text = encode(type, fields);
  const bytes = [...HEADER];
  for (const ch of text) bytes.push(ch.charCodeAt(0) & 0x7f);
  bytes.push(FOOTER);
  return Uint8Array.from(bytes);
}

export function fromSysex(data) {
  const bytes = Array.from(data);
  for (let i = 0; i < HEADER.length; i++) if (bytes[i] !== HEADER[i]) return null;
  const end = bytes[bytes.length - 1] === FOOTER ? bytes.length - 1 : bytes.length;
  const text = String.fromCharCode(...bytes.slice(HEADER.length, end));
  return decode(text);
}

// "3:Lead Vox;5:Double" -> [{index:3,name:'Lead Vox'}, ...]
export function parseArmed(text) {
  if (!text) return [];
  return text.split(';').filter(Boolean).map((item) => {
    const i = item.indexOf(':');
    return { index: Number(item.slice(0, i)), name: item.slice(i + 1) };
  });
}

// Fields from the script arrive as strings; turn them into a DAW state object.
export function parseState(fields, prev = {}) {
  const num = (k, d) => (fields[k] === undefined ? d : Number(fields[k]));
  return {
    ...prev,
    playing: fields.playing === undefined ? prev.playing : fields.playing === '1',
    recording: fields.recording === undefined ? prev.recording : fields.recording === '1',
    songMode: fields.songmode === undefined ? prev.songMode : fields.songmode === '1',
    armed: fields.armed === undefined ? prev.armed || [] : parseArmed(fields.armed),
    tempo: num('tempo', prev.tempo),
    pos: num('pos', prev.pos ?? 0),
    bar: num('bar', prev.bar ?? 1),
    job: fields.job === undefined ? prev.job : fields.job,
  };
}
