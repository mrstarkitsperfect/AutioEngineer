// Finding the mixer track someone means: "my vocal" -> "Lead Vox".

const ALIASES = [
  { say: /^(me|my ?self|vocals?|vox|voice|lead|lead vocals?|lead vox|mic)$/, name: /vox|vocal|voice|\blead\b|\bmic\b/i, not: /ad.?lib|double|dbl|harmon|\bbg|back/i, armed: true },
  { say: /^(beat|instrumental|music|track)$/, name: /beat|instrumental|\binst\b|music|2.?track/i },
  { say: /^ad.?libs?$/, name: /ad.?lib/i },
  { say: /^(doubles?|dubs?)$/, name: /double|\bdbl\b|\bdubs?\b/i },
  { say: /^(harmony|harmonies)$/, name: /harmon/i },
  { say: /^(everything|master|whole mix|mix)$/, name: /^master$/i },
];

const squash = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

// Returns { track } or { error } in words the artist can act on.
export function findTrack(tracks, said, armed = []) {
  const want = squash(said);
  if (!want) return { error: 'Which track?' };
  const pick = (list) => {
    if (list.length === 1) return { track: list[0] };
    if (list.length > 1) return { error: `Which one: ${list.slice(0, 5).map((t) => t.name).join(', ')}?` };
    return null;
  };
  const exact = pick(tracks.filter((t) => squash(t.name) === want));
  if (exact) return exact;
  const insert = String(said).toLowerCase().match(/^(?:insert|track) (\d+)$/);
  const byNumber = insert && tracks.find((t) => t.index === Number(insert[1]));
  if (byNumber) return { track: byNumber };
  const alias = ALIASES.find((a) => a.say.test(String(said).toLowerCase().trim()));
  if (alias) {
    const hit = pick(tracks.filter((t) => alias.name.test(t.name) && !alias.not?.test(t.name)));
    if (hit) return hit;
    // "My vocal" with nothing named that way: the one armed insert is the mic.
    if (alias.armed && armed.length === 1) {
      const t = tracks.find((x) => x.index === armed[0].index);
      if (t) return { track: t };
    }
  }
  const singular = want.replace(/s$/, '');
  const part = want.length > 2 ? pick(tracks.filter((t) => squash(t.name).includes(want) || squash(t.name).includes(singular))) : null;
  if (part) return part;
  const names = tracks.filter((t) => t.index).map((t) => t.name);
  return { error: names.length ? `I don't see "${said}" in the mixer. I see: ${names.slice(0, 8).join(', ')}.` : `I don't see "${said}". Name your mixer inserts in FL (like "Lead Vox" and "Beat") so I know which is which.` };
}
