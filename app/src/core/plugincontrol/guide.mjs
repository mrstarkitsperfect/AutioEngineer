// What plugins and their controls do, in plain words, with starting points for a vocal.
// Knows plugins by kind, so it can explain one it has never seen from its name and controls.

// said: what people call it. names: what plugin makers call it, best first.
export const CONCEPTS = {
  threshold: { said: /\bthresh/, names: [/^threshold/, /thresh/, /\bthr\b/, /peak reduction/], does: 'how loud you have to be before it reacts. Lower means it works more' },
  ratio: { said: /\bratio\b/, names: [/^ratio/, /ratio/], does: 'how hard it pushes loud parts down. 4:1 is a normal vocal setting' },
  attack: { said: /\battack\b/, names: [/^attack/, /attack/, /\batt?k?\b/], does: 'how fast it grabs. Faster is smoother, slower keeps the punch of the words' },
  release: { said: /\brelease\b/, names: [/^release/, /release/, /\brel\b/], does: 'how fast it lets go' },
  retune: { said: /\b(retune|re tune|tuning) ?(speed)?\b|\bhow fast it tunes\b/, names: [/retune/, /tune speed/, /^speed$/, /speed/], does: 'how fast it pulls you to the note. 0 is the robot sound, 20 to 40 is natural' },
  humanize: { said: /\bhumani[sz]e\b/, names: [/humani/], does: 'lets held notes breathe so tuning sounds less stiff' },
  predelay: { said: /\bpre ?delay\b/, names: [/pre ?delay/, /\bpre ?dly\b/], does: 'a gap before the reverb starts, which keeps the words clear' },
  decay: { said: /\b(decay|reverb time|length|tail|size)\b/, names: [/^decay/, /decay/, /reverb time/, /^time$/, /size/, /length/], does: 'how long the tail rings' },
  feedback: { said: /\b(feedback|repeats|regen)\b/, names: [/feedback/, /\bfb\b/, /regen/, /repeat/], does: 'how many echoes you hear' },
  time: { said: /\b(delay )?time\b|\bspeed of the delay\b/, names: [/^(delay )?time/, /time/, /\bdelay$/, /note/], does: 'the space between echoes' },
  mix: { said: /\b(mix|wet|wetness|dry wet|dry\/wet|blend|amount of (reverb|delay|effect))\b/, names: [/^(dry wet|wet dry|mix|dry wet mix)$/, /\bmix\b/, /^wet/, /\bwet\b/, /blend/], does: 'how much effect against the clean sound' },
  drive: { said: /\b(drive|saturation|distortion|dirt|grit|warmth)\b/, names: [/^drive/, /drive/, /satur/, /distort/, /warm/], does: 'how much grit it adds' },
  cutoff: { said: /\b(cut ?off|filter|low cut|high pass|lowcut)\b/, names: [/cut ?off/, /low ?cut/, /high ?pass/, /\bhpf?\b/, /filter/], does: 'where the filter starts cutting' },
  freq: { said: /\b(freq|frequency|hz)\b/, names: [/^freq/, /freq/], does: 'which part of the sound it works on' },
  q: { said: /^(q|width|bandwidth|resonance|reso)$/, names: [/^q$/, /\bq\b/, /reso/, /bandwidth/, /width/], does: 'how narrow or wide the change is' },
  input: { said: /\binput( gain| level)?\b/, names: [/^input/, /\binput\b/, /\bin gain\b/], does: 'how hot the sound goes in' },
  output: { said: /\b(output|make ?up|makeup gain|volume|level|gain)\b/, names: [/^output/, /make ?up/, /\boutput\b/, /^gain$/, /^(volume|level)$/, /gain/, /level/], does: 'how loud it comes out. Match it to the bypassed level, so louder doesn\'t fool you' },
  range: { said: /\b(range|depth|amount|intensity|reduction)\b/, names: [/^amount/, /range/, /depth/, /amount/, /intensity/, /reduction/], does: 'how much it is allowed to do' },
  ceiling: { said: /\b(ceiling|out ceiling)\b/, names: [/ceiling/, /out ceil/, /limit/], does: 'the loudest it will let anything get. -1 dB is safe for streaming' },
};

// Start here for a vocal. `set` names a concept and a value in its own unit.
export const KINDS = {
  Compressor: { does: 'evens out loud and soft words so your voice stays in front', start: 'Set the ratio near 4:1 and bring the threshold down until it takes off 3 to 6 dB on loud words. Attack around 10 ms, release around 60 ms, then raise the output to match', show: ['threshold', 'ratio', 'attack', 'release', 'output'] },
  'Compressor (1176 style)': { does: 'grabs fast and adds attitude. Great on rap vocals', start: 'Pick 4:1. On this kind there is often no threshold: turn the input up until it takes off 3 to 7 dB, then set the output. Its attack and release run backwards on the original, so higher is faster', show: ['input', 'output', 'attack', 'release', 'ratio'] },
  'Compressor (LA-2A style)': { does: 'slow, smooth leveling. Great on singing, or after a fast compressor', start: 'Turn peak reduction up until it takes off about 3 dB, then bring the gain back up', show: ['threshold', 'output'] },
  'Bus compressor (SSL style)': { does: 'glues a group of tracks or the whole mix together', start: '2:1 or 4:1, slow attack (30 ms), auto release, and only 1 to 3 dB of reduction', show: ['threshold', 'ratio', 'attack', 'release', 'output'] },
  EQ: { does: 'turns parts of the sound up or down', start: 'Cut the lows under about 90 Hz, take 2 or 3 dB out near 300 Hz if it is muddy, and add a little near 4 kHz if words get lost. Cut before you boost', show: ['freq', 'output', 'q'] },
  'EQ (Pultec style)': { does: 'broad, musical tone shaping', start: 'Add a little at 10 or 12 kHz for air. Small moves', show: ['freq', 'output'] },
  'De-esser': { does: 'turns down only the sharp S and T sounds', start: 'Point it at 6 to 8 kHz and lower the threshold until S sounds stop stinging, 3 to 5 dB at most. Too much gives you a lisp', show: ['threshold', 'freq', 'range'] },
  'Pitch correction': { does: 'pulls your notes to the key of the song', start: 'Set the key first: the wrong key is why it sounds broken. Retune speed 0 to 10 for the robot sound, 20 to 40 for natural. Put it first in the chain', show: ['retune', 'humanize', 'mix'] },
  Limiter: { does: 'stops peaks and makes things louder. Last on the master', start: 'Set the ceiling to -1 dB, then lower the threshold (or raise the gain) until it takes off 2 to 4 dB', show: ['threshold', 'ceiling', 'release', 'output'] },
  Reverb: { does: 'puts your voice in a room', start: 'Decay around 1.2 to 1.8 seconds, pre-delay 20 to 40 ms, and a low mix (10 to 15%). If you clearly hear it, it is usually too much', show: ['mix', 'decay', 'predelay'] },
  Delay: { does: 'echoes your voice in time with the beat', start: 'Quarter or eighth notes, feedback around 20 to 30%, mix around 10 to 15%. Filter the lows and highs out of the echoes', show: ['time', 'feedback', 'mix'] },
  Saturation: { does: 'adds warmth and grit so a voice cuts through small speakers', start: 'Bring the drive up until you hear it, then back off a little. Match the output', show: ['drive', 'mix', 'output'] },
  Gate: { does: 'closes the mic between words so room noise goes away', start: 'Raise the threshold until the gaps go quiet but the ends of words stay. Release around 100 ms', show: ['threshold', 'attack', 'release', 'range'] },
  Cleanup: { does: 'removes noise, hiss or room sound', start: 'Use as little as you can get away with. Too much makes a voice sound underwater', show: ['threshold', 'range', 'mix'] },
  'Width / doubler': { does: 'spreads a sound to the sides', start: 'Use it on doubles, ad libs or the hook, not the lead. Check it in mono after', show: ['range', 'mix'] },
  Instrument: { does: 'makes sound from notes', start: 'Pick a preset close to what you hear, then shape it with the cutoff and the release', show: ['cutoff', 'attack', 'release', 'output'] },
};
