// Reads the words in a picture of the screen, on this computer (Tesseract, Apache 2.0).
//   const reader = new Reader(folderWithTrainedData);
//   await reader.read(pngBuffer) -> [{ text, words: [{ text, box }], box: { x, y, w, h } }]

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const boxOf = (b) => ({ x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 });

export class Reader {
  constructor(folder) {
    this.folder = folder;
    this.worker = null;
    this.queue = Promise.resolve();
  }

  open() {
    this.worker ||= (async () => {
      const { createWorker, OEM, PSM } = require('tesseract.js');
      // It reads in a thread of its own, and threads can't open files inside the packed app,
      // so those files sit next to it (asarUnpack in package.json).
      const outside = (p) => p.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
      const w = await new Promise((ok, no) => {
        createWorker('eng', OEM.LSTM_ONLY, {
          langPath: outside(this.folder), workerPath: outside(require.resolve('tesseract.js/src/worker-script/node/index.js')), cacheMethod: 'none', gzip: true, errorHandler: (e) => no(new Error(String(e?.message || e))),
        }).then(ok, no);
        setTimeout(() => no(new Error('the reader didn\'t start')), 30000).unref?.();
      });
      await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '150' }); // a screen is scattered words, not a page
      return w;
    })().catch((err) => { this.worker = null; throw err; });
    return this.worker;
  }

  // One picture at a time.
  read(png) {
    const job = this.queue.then(async () => {
      const { data } = await (await this.open()).recognize(png, {}, { blocks: true, text: false });
      return (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).map((l) => {
        const words = l.words.filter((w) => w.confidence > 35 && /[a-z0-9]/i.test(w.text)).map((w) => ({ text: w.text, box: boxOf(w.bbox) }));
        return { text: words.map((w) => w.text).join(' '), words, box: boxOf(l.bbox) };
      }).filter((l) => l.text);
    });
    this.queue = job.catch(() => {});
    return job;
  }

  async close() {
    const w = this.worker;
    this.worker = null;
    await (await w)?.terminate();
  }
}
