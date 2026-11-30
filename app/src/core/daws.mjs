// DAW catalog, most popular first (spec: first-run picker), plus install detection.
// `level` is what this build can do with each DAW:
//   full  = adapter built in this prototype
//   basic = Basic mode (Mackie Control + Bridge), coming next
export const DAWS = [
  { id: 'fl', name: 'FL Studio', short: 'FL', level: 'full', color: '#FF8A00' },
  { id: 'ableton', name: 'Ableton Live', short: 'Live', level: 'basic', color: '#C9C9C9' },
  { id: 'logic', name: 'Logic Pro', short: 'LP', level: 'basic', color: '#A0A8FF', mac: true, note: 'Full support is next after FL Studio.' },
  { id: 'protools', name: 'Pro Tools', short: 'PT', level: 'basic', color: '#8E7CFF' },
  { id: 'studioone', name: 'Studio One', short: 'S1', level: 'basic', color: '#4FA3FF' },
  { id: 'cubase', name: 'Cubase', short: 'Cu', level: 'basic', color: '#E04B4B' },
  { id: 'reaper', name: 'REAPER', short: 'R', level: 'basic', color: '#6CCF6C' },
  { id: 'garageband', name: 'GarageBand', short: 'GB', level: 'basic', color: '#FFB74D', mac: true },
  { id: 'bitwig', name: 'Bitwig Studio', short: 'BW', level: 'basic', color: '#FF6A3D' },
  { id: 'other', name: 'Other', short: '…', level: 'basic', color: '#888888' },
];

// Where each DAW usually installs. A pattern ending in * matches a folder prefix.
export const INSTALL_PATHS = {
  win32: {
    fl: ['C:/Program Files/Image-Line/FL Studio*', 'C:/Program Files (x86)/Image-Line/FL Studio*'],
    ableton: ['C:/ProgramData/Ableton/Live*'],
    protools: ['C:/Program Files/Avid/Pro Tools'],
    studioone: ['C:/Program Files/PreSonus/Studio One*', 'C:/Program Files/Fender/Studio One*'],
    cubase: ['C:/Program Files/Steinberg/Cubase*'],
    reaper: ['C:/Program Files/REAPER (x64)', 'C:/Program Files/REAPER'],
    bitwig: ['C:/Program Files/Bitwig Studio'],
  },
  darwin: {
    fl: ['/Applications/FL Studio*'],
    ableton: ['/Applications/Ableton Live*'],
    logic: ['/Applications/Logic Pro*'],
    protools: ['/Applications/Pro Tools*'],
    studioone: ['/Applications/Studio One*'],
    cubase: ['/Applications/Cubase*'],
    reaper: ['/Applications/REAPER*'],
    garageband: ['/Applications/GarageBand*'],
    bitwig: ['/Applications/Bitwig Studio*'],
  },
};

// `fs` and `path` are passed in so this runs in tests with a fake disk.
export function detectInstalled({ fs, path, platform }) {
  const table = INSTALL_PATHS[platform] || {};
  const found = [];
  for (const [id, patterns] of Object.entries(table)) {
    const hits = [];
    for (const pattern of patterns) {
      if (pattern.endsWith('*')) {
        const dir = path.dirname(pattern);
        const prefix = path.basename(pattern).slice(0, -1);
        let entries = [];
        try {
          entries = fs.readdirSync(dir);
        } catch {
          continue;
        }
        for (const e of entries) if (e.startsWith(prefix)) hits.push(path.join(dir, e));
      } else if (fs.existsSync(pattern)) {
        hits.push(pattern);
      }
    }
    if (hits.length) found.push({ id, paths: hits, versions: hits.map((h) => versionFromPath(id, h)).filter(Boolean) });
  }
  return found;
}

export function versionFromPath(id, p) {
  const base = p.split(/[\\/]/).pop();
  if (id === 'fl') {
    const m = base.match(/FL Studio\s*(\d{2,4})/i);
    return m ? m[1] : null;
  }
  const m = base.match(/(\d+(\.\d+)?)/);
  return m ? m[1] : null;
}
