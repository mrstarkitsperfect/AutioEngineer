// Where FL Studio keeps its user data (scripts, plugin database).
//
// FL's default is Documents\Image-Line, but Windows often moves Documents into
// OneDrive, and FL lets you pick any folder (Options > File > User data folder).
// We look in every likely place, plus the folder the user picked in our Settings.

export function flUserDataCandidates({ path, home, documents, env = {}, chosen = null }) {
  const docs = [
    documents,
    env.OneDrive && path.join(env.OneDrive, 'Documents'),
    env.OneDriveConsumer && path.join(env.OneDriveConsumer, 'Documents'),
    path.join(home, 'OneDrive', 'Documents'),
    path.join(home, 'Documents'),
  ].filter(Boolean);
  const list = [];
  if (chosen) list.push(normalizeChosen(path, chosen));
  for (const d of docs) list.push(path.join(d, 'Image-Line'));
  const seen = new Set();
  return list.filter((p) => {
    const key = p.toLowerCase().replace(/[\\/]+$/, '');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Accept the Image-Line folder itself, its parent, or the "FL Studio" folder inside it.
export function normalizeChosen(path, chosen) {
  const trimmed = chosen.replace(/[\\/]+$/, '');
  const base = path.basename(trimmed).toLowerCase();
  if (base === 'image-line') return trimmed;
  if (base === 'fl studio') return path.dirname(trimmed);
  return path.join(trimmed, 'Image-Line');
}

// The candidates FL has actually used (they contain FL Studio\Settings).
export function existingFlUserData({ fs, path, candidates }) {
  return candidates.filter((c) => fs.existsSync(path.join(c, 'FL Studio', 'Settings')));
}

export const hardwareDir = (path, userData) => path.join(userData, 'FL Studio', 'Settings', 'Hardware');
export const pluginDatabaseDir = (path, userData) => path.join(userData, 'FL Studio', 'Presets', 'Plugin database', 'Installed');
