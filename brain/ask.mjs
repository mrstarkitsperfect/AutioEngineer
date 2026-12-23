// Ask Autio from any program: one JSON request in, one JSON answer out.
//   echo '{"text":"my vocal feels buried","context":{"mixer":[{"name":"Lead Vox","db":0}],"tempo":140}}' | node brain/ask.mjs
//   node brain/ask.mjs turn the beat way down
import fs from 'node:fs';
import { Autio } from '../app/src/core/autio/autio.mjs';

const said = process.argv.slice(2).join(' ');
const request = said ? { text: said } : JSON.parse(fs.readFileSync(0, 'utf8'));
const autio = new Autio(fs.readFileSync(new URL('../app/src/core/autio/autio.bin', import.meta.url)));
console.log(JSON.stringify({ ...autio.ask(request), meaning: autio.understand(request.text) }, null, said ? 2 : 0));
