// ---- what kind of plugin is it? (a small knowledge base, matched by name) ----

const KNOWN = [
  [/cla-?76|1176|\bfet\b|76 compressor/i, 'Compressor (1176 style)'],
  [/la-?2a|cla-?2a|opto/i, 'Compressor (LA-2A style)'],
  [/ssl|bus comp|glue/i, 'Bus compressor (SSL style)'],
  [/pultec|eqp|puigtec/i, 'EQ (Pultec style)'],
  [/de-?ess|sibil/i, 'De-esser'],
  [/auto-?tune|melodyne|waves tune|graillon|pitcher|newtone|\btune\b/i, 'Pitch correction'],
  [/limiter|maximi[sz]er|maximus|\bl[123]\b|pro-l/i, 'Limiter'],
  [/pro-q|\beq\b|equali[sz]er|parametric/i, 'EQ'],
  [/comp|pro-c|dynamics/i, 'Compressor'],
  [/reverb|verb|plate|hall|room|valhalla/i, 'Reverb'],
  [/delay|echo|h-?delay/i, 'Delay'],
  [/soundgoodi[sz]er|satur|tape|decapitator|distort|fast dist|waveshap|drive|tube/i, 'Saturation'],
  [/gate|expander/i, 'Gate'],
  [/denois|noise|rx |clarity|voice de/i, 'Cleanup'],
  [/doubler|chorus|width|imager|stereo/i, 'Width / doubler'],
  [/kontakt|serum|omnisphere|sylenth|vital|nexus|massive|harmor|sytrus|3x ?osc|\bflex\b|purity|electra|piano|synth|sampler/i, 'Instrument'],
];

export function categorize(name) {
  for (const [re, cat] of KNOWN) if (re.test(name)) return cat;
  return 'Unknown (will classify by sound later)';
}
