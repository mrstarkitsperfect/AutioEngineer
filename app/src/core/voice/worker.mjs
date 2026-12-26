// Listening runs on its own thread, so writing words down never freezes the app.
import { parentPort, workerData } from 'node:worker_threads';
import { Ear } from './ear.mjs';
import { Listener } from './listener.mjs';

let ear = null;
const listener = new Listener({
  hear: (audio) => ear.hear(audio),
  onEvent: (e) => parentPort.postMessage(e),
});

const orders = {
  sound: (m) => listener.feed(m.audio),
  state: (m) => listener.setState(m.state),
  taught: (m) => { listener.taught = m.taught; },
  lesson: (m) => {
    if (m.on) listener.startLesson(m.kind);
    else parentPort.postMessage({ t: 'lesson', ...listener.endLesson() });
  },
  reset: () => listener.reset(),
};

try {
  ear = await Ear.open(workerData.model);
  parentPort.on('message', (m) => orders[m.t]?.(m));
  parentPort.postMessage({ t: 'ready' });
} catch (err) {
  parentPort.postMessage({ t: 'failed', error: err.message });
}
