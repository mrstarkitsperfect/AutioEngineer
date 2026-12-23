// What Autio knows about recording and mixing, in the words it says to the artist.
// Settings are common starting points for vocals over a beat, meant to be checked by ear.

export const ANSWERS = {
  VOCALCHAIN: 'A solid order for vocals: pitch correction first, then EQ (low cut around 90 Hz), a compressor at 4:1 catching 3 to 6 dB, a de-esser around 6 to 8 kHz, a touch of high shelf for air, and reverb and delay on their own sends. You can load your plugins in that order from the Mix tab.',
  EQ: 'For vocals, start with a low cut around 80 to 100 Hz. If it sounds boxy, take 2 to 3 dB out near 300 to 400 Hz. If it hides behind the beat, add about 2 dB near 3 to 4 kHz. For air, lift a little above 10 kHz. In FL that is Fruity Parametric EQ 2. Tell me "cut the mids on my vocal" and I can turn the mixer EQ for you on newer FL versions.',
  COMP: 'For rap or sung vocals, try ratio 4:1, attack 5 to 10 ms, release 50 to 80 ms, and lower the threshold until loud words come down 3 to 6 dB. Then turn the make-up gain up to match the level you had. If it starts to pump or sound choked, ease the threshold back.',
  REVERB: 'Put reverb on its own mixer insert and send the vocal to it, so you can turn it up or down on its own. Start with a decay of 1 to 1.8 seconds and a pre-delay of 20 to 40 ms, and cut the lows below 300 Hz on the reverb. Raise it until you notice it, then back it off a little. Fruity Reeverb 2 does this.',
  DELAY: 'Put a delay on its own insert and send the vocal to it. A 1/4 note works for space, and 1/8 for bounce. Keep feedback around 20 to 30% and filter out the lows. For a throw, turn the send up only on the last word of a line.',
  AUTOTUNE: 'Pitch correction goes first in the chain, and it needs the song\'s key. For the hard tuned sound, set the retune speed to its fastest. For a natural sound, slow it to around 20 to 40 ms. In FL, Pitcher does it live and NewTone fixes single notes, if your edition includes them.',
  DEESS: 'A de-esser turns down only the sharp "s" sounds. Put it after the compressor, set it around 6 to 8 kHz, and lower the threshold until the s\'s calm down by 3 to 6 dB. If you start to lisp, back it off.',
  MASTER: 'Finish the mix first and leave the master peaking around -6 dB. Then on the master: a gentle EQ if it needs one, light compression (1 to 2 dB), and a limiter last with its ceiling at -1 dB. Raise the limiter until it is loud enough, and stop when the drums lose their punch. Compare with a song you like at the same volume.',
  LOUDNESS: 'Spotify plays songs back at about -14 LUFS, so it turns louder masters down. Most rap and pop masters still land around -10 to -8 LUFS because they feel fuller. Keep the ceiling at -1 dB so the upload doesn\'t distort, and stop before the drums go flat.',
  SIDECHAIN: 'Sidechaining lets the kick push the 808 down for a moment, so both fit. Send the kick\'s insert to the 808\'s insert as a sidechain, put Fruity Limiter on the 808 in COMP mode, pick the kick as the sidechain input, then lower the threshold until the 808 dips 3 to 6 dB with a quick release. The same trick can dip the beat 1 to 2 dB under your voice.',
  EXPORT: 'In FL go to File, then Export, and pick Wave file for the real master (24-bit WAV) or MP3 at 320 kbps for sending around. Set it to Full song so it doesn\'t export just one pattern. For stems, tick "Split mixer tracks".',
  DOUBLES: 'Double the hook, and the ends of lines in the verse that need weight. Record them again for real; copying the same take only makes it louder. Keep doubles about 6 dB under the lead, and pan a pair around 40 to 70% left and right. After a good take, say "stack that" and I\'ll set the double up.',
  ADLIBS: 'Leave ad-libs for last. Listen to the finished verse and answer yourself in the gaps, with more energy than the lead. Sit them 4 to 8 dB lower, pan them a bit off center, and give them more delay or reverb than the lead so they feel further back.',
  MICTECH: 'Stand about a hand\'s length from the mic, 6 to 8 inches, with a pop filter halfway. Aim slightly past the mic instead of straight into it, so p\'s and b\'s don\'t pop. Step back a little on the loud parts. Soft things behind you, like a closet of clothes or a blanket, help more than foam behind the mic.',
  GAIN: 'Rap or sing your loudest part and set the gain on your interface so the peaks land between -12 and -6 dB in FL. It should never touch 0. Quieter is fine and fixable; clipping isn\'t.',
  LATENCY: 'In FL open Options, then Audio settings. Pick your interface\'s own ASIO driver, or FL Studio ASIO if it has none, and set the buffer to about 128 to 256 samples. If it crackles, go one step up. Turn off heavy plugins on the master while you record, or use direct monitoring on your interface.',
  ARRANGE: 'A shape that works: 4 bar intro, 8 bar hook, 16 bar verse, 8 bar hook, 12 to 16 bar verse, 8 bar hook, short outro. Change something every 4 or 8 bars, like dropping the kick or adding an ad-lib, so it keeps moving. Getting to the hook inside 30 seconds helps.',
  TEMPO: 'Usual ranges: trap 130 to 150 BPM, drill 138 to 145, boom bap 85 to 95, R&B 60 to 80, Jersey club 130 to 145, house 120 to 128, reggaeton 88 to 100, lo-fi 70 to 85. Pick the one where you can say your fastest line cleanly. Tell me a number and I\'ll set it.',
  KEYFIND: 'Play the bass note that feels like home, where the loop could stop. That is usually the key. If the note three steps above it sounds right, it is minor. Free key finders on the web work on a bounced loop too. Once you know it, say it with the beat, like "trap beat in F minor".',
  TUNE808: 'Open the 808 in the Channel Rack and find what note the sample really is, with a tuner on its insert. Set the channel\'s root note to that, so the notes you play match the song\'s key. For slides, turn on Cut itself and Porta, or draw slide notes in the piano roll. When I write a beat with a key, I put the 808 on that key.',
  MIXORDER: 'Start with every fader down. Bring up the kick and 808 until they feel right, then the snare, then the lead vocal on top of that. Fit the melody in around the vocal, then hats, doubles and ad-libs. Get the levels right before you add any plugin; that is most of the mix. Ask me to "check my mix" and I\'ll look at your faders.',
  PITCHSHIFT: 'For a deeper or higher voice, open the recorded clip in FL and turn its Pitch knob: 1 to 3 semitones down sounds deeper and still like you, 12 is the monster effect. Set the clip\'s stretch mode to e3 or Pro so it keeps its timing. It sits best as a quiet layer under the normal vocal.',
  REFERENCE: 'I can\'t copy a person\'s voice, but you can get close to a finished sound. Drop a song you like on its own insert, turn it down until it is as loud as your mix, and switch between the two. Listen to one thing at a time: how loud the vocal is, how bright, how much reverb, how much low end. Tell me what yours is missing, like "my vocal sounds dull", and I\'ll suggest the move.',
  VOICECARE: 'Warm up for five minutes first: hum up and down, then lip trills, then the hook at half volume. Drink room-temperature water. Mark your breaths in the lyrics, and punch in the lines where you run out of air instead of forcing them. If your throat hurts, stop for the day. Pushing through it makes the next take worse and can hurt your voice.',
  GEAR: 'I can\'t check prices or today\'s models. What matters most, in order: a quiet, soft room, then an XLR mic with an interface, then closed-back headphones. A dynamic mic hears less of a bad room; a condenser sounds more open in a good one. Any mic that isn\'t clipping can make a finished song.',
  HEADPHONES: 'Record with closed-back headphones so the beat doesn\'t leak into the mic, and turn them down as far as you can. Mixing on headphones is fine if you check it in a car, on a phone and on small speakers before you call it done. If the bass vanishes on the phone, it needs more in the mids, not more volume.',
};

// Said when something sounds wrong: what to try beyond the moves in the plan.
export const FIXES = {
  BURIED: 'If it still hides after that, dip the beat a little around 3 kHz, where words live.',
  TOOLOUD: 'Check it again at low volume. That is where the balance shows.',
  MUDDY: 'Mud lives around 200 to 500 Hz. Cutting a little there on more than one track beats a big cut on one.',
  HARSH: 'If only a few words bite, a de-esser around 5 to 8 kHz is gentler than EQ.',
  THIN: 'Standing a little closer to the mic on the next take also adds body.',
  BOOMY: 'Low-cut everything that isn\'t the kick or the 808 at around 100 Hz. That clears the most.',
  CLIP: 'If the crackle is in the recording itself, no fader can fix it. Turn the gain down on your interface and do that take again.',
  SIBILANT: 'The best fix is a de-esser around 6 to 8 kHz, taking 3 to 6 dB off the s\'s. Aim slightly past the mic on the next take.',
  EMPTY: 'Real doubles on the hook, a soft pad or a delay throw at the end of lines also fill space.',
  CROWDED: 'If two parts play at the same time in the same range, mute one and see if you miss it.',
  DRY: 'I can\'t load effects, so this one is yours: a reverb on its own insert with a 1 to 1.8 second decay and 20 to 40 ms pre-delay, sent just until you notice it.',
  DULL: 'A little saturation or compression brings life as well. Energy in the take matters most.',
  PITCHY: 'Set your pitch correction to the song\'s key, put it first in the chain, and start around 20 ms. For a single bad note, punching that line again usually beats fixing it.',
  OFFTIME: 'In the playlist, zoom in and slide the clip until the first word lines up with the lead. If the whole take drags, your headphones may be late: ask me about latency.',
  NOISE: 'Turn off fans and the AC, move the mic away from the computer, and lower the gain while you get closer to the mic. A noise gate set just above the hiss hides it between lines.',
  LATENCY: 'Your headphones are getting the voice late. In FL open Options, then Audio settings, pick your interface\'s ASIO driver or FL Studio ASIO, and set the buffer to 128 to 256 samples. Turn off heavy plugins on the master while you record.',
  UNEVEN: 'A compressor at 4:1, attack 5 to 10 ms, release 50 to 80 ms, taking 3 to 6 dB off the loud words will hold it steady. For single words, use the clip\'s own volume in the playlist.',
  WEAK: 'Also check that the kick and the 808 aren\'t hitting at exactly the same moment and canceling out. Ask me about sidechain for that.',
  NARROW: 'Keep the kick, 808 and lead vocal in the middle, so it still works on a phone.',
};

export const WHO = 'I\'m Autio, AutioEngineer\'s own AI. I run on this computer, with no internet and nothing to pay per question. I can move faders, pan, mute, solo, EQ, width and tempo, set up your next take or punch, write and change drum patterns, and tell you how to fix what sounds off. With the AutioEngineer Bridge on a track I can listen to it too. I can\'t write lyrics, place clips on the playlist or load plugins.';

export const CANT = {
  PLACE: 'FL doesn\'t let a script put patterns on the playlist, so that part is yours: pick the pattern and paint it in. The names I give them say where they go.',
  PLUGIN: 'I can\'t load sounds, plugins or new tracks into FL. Drop it in yourself and name the insert, then I can take it from there. Effects for your voice can go in through the Mix tab.',
  FILE: 'I don\'t open or save projects. Press Ctrl+S in FL, or Ctrl+N there to save it as a new version.',
  DELETE: 'I never delete anything from your project. If you want something gone, take it out in FL yourself. If you mean my last change, say "undo".',
  HEAR: 'I hear through the AutioEngineer Bridge. Put it on your vocal insert, and one on the Master to hear the whole song, then ask me again while it plays. Until then, tell me what bothers you, like "my vocal sounds muddy", and I\'ll suggest the fix.',
};

export const LYRICS = 'Writing lyrics is past me for now, and I\'d rather say so than hand you bad bars. If you\'re stuck: say the one thing the song is about in a plain sentence and use that as the last line of the hook, then mumble the melody over the beat and fill in words that fit the rhythm.';
