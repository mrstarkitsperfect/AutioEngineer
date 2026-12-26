// Builds app/models/words/words.txt: common words with how they sound, for rhymes and syllables.
//   node brain/rhymes.mjs <cmu-pronouncing-dictionary/index.js> <vocab.json of an open tokenizer>
// Sounds: CMU Pronouncing Dictionary (BSD). Order (common first): how early a tokenizer learned the word.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [cmu, vocabFile] = process.argv.slice(2);
const { dictionary } = await import(pathToFileURL(path.resolve(cmu)));
const vocab = JSON.parse(fs.readFileSync(vocabFile, 'utf8'));
// Pieces like "ve" and "con" are common tokens too, so short words have to be on this list.
const SHORT = new Set(`a i am an as at be by do go he hi if in is it me my no of oh on or ox so to up us we ya yo act add age ago aid aim air ale all and ant any ape are arm art ash ask ate axe bad bag bar bat bay bed bee beg bet bib big bin bit bow box boy bud bug bun bus but buy bye cab can cap car cat cop cot cow cry cub cue cup cut dad dam day den dew did die dig dim dip dog dot dry due dug dye ear eat egg ego elf end era eve eye fan far fat fed fee few fig fin fit fix flu fly fog for fox fry fun fur gap gas gem get god got gum gun gut guy gym had ham has hat hay her hen hey hid him hip his hit hog hop hot how hug hum hut ice ill ink inn its jam jar jaw jet job jog joy jug key kid kin kit lab lad lap law lay led leg let lid lie lip lit log lot low mad man map mat may men met mix mob mom mop mud mug nap net new nod nor not now nut oak odd off oil old one our out owe own pad pan paw pay pen pet pie pig pin pit pop pot pub put rag ran rap rat raw ray red rib rid rig rim rip rob rod rot row rub rug run sad sat saw say sea see set sew she shy sin sip sir sit six ski sky sly sob son soy spa spy sub sue sum sun tab tag tan tap tar tax tea ten the tie tin tip toe ton too top toy try tub two use van vet via vow wag war was wax way web wed wet who why wig win wit woe won wow yes yet you zip zoo`.split(' '));
const rows = [];
for (const [token, rank] of Object.entries(vocab)) {
  const word = token.slice(1);
  if (token[0] !== 'Ġ' || !/^[a-z]+('[a-z]+)?$/.test(word) || !dictionary[word]) continue;
  if (word.length < 4 && !SHORT.has(word)) continue;
  rows.push([rank, word, dictionary[word]]);
}
rows.sort((a, b) => a[0] - b[0]);
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../app/models/words/words.txt');
fs.writeFileSync(out, rows.map(([, w, s]) => `${w} ${s}`).join('\n'));
console.log(rows.length, 'words', fs.statSync(out).size, 'bytes');
