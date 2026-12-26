// Talking to Autio. The listening itself happens in the main process (src/core/voice); this
// side opens the microphone, decides who a sentence was for, and passes it to the Engineer.

import { decide } from '../src/core/voice/heard.mjs';

const FOLLOW_UP = 7000; // after Autio answers, the name isn't needed for this long
const SHOW = { rapping: 'Rapping', singing: 'Singing', someone: 'Not for me', take: 'Take rolling', noise: 'Listening' };

export class Voice {
  // getState: () => ({ playing, recording, tempo, waiting })   tell: async (text) => {}
  // understood: async (text) => is this clearly a studio request?
  constructor({ ae, getState, tell, understood, onChange }) {
    Object.assign(this, { ae, getState, tell, understood, onChange });
    this.on = false;
    this.status = 'Off';
    this.error = '';
    this.from = ''; // 'fl' or 'windows'
    this.heard = '';
    this.lesson = null;
    this.until = 0;
    this.stream = null;
    this.sent = '';
    ae.onVoice?.((e) => this.event(e));
  }

  async start({ taught = null, deviceId = '' } = {}) {
    if (this.on) return;
    this.on = true;
    this.set('Getting ready…');
    const r = await this.ae.voiceStart({ taught });
    if (!r.ok) {
      this.on = false;
      this.error = r.error;
      this.set('Off');
      return;
    }
    await this.openMic(deviceId);
    this.timer = setInterval(() => this.push(), 200);
    this.set('Listening');
  }

  // The same microphone through Windows. If FL's audio driver won't share it, the Bridge on
  // the vocal insert still hears it, so failing here is fine.
  async openMic(deviceId) {
    this.error = '';
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      this.context = new AudioContext({ sampleRate: 16000 });
      await this.context.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
      const node = new AudioWorkletNode(this.context, 'ae-mic', { numberOfOutputs: 0 });
      node.port.onmessage = (e) => this.ae.voiceSound(e.data);
      this.context.createMediaStreamSource(this.stream).connect(node);
      this.mics = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications').map((d) => ({ value: d.deviceId, label: d.label || 'Microphone' }));
    } catch (err) {
      this.closeMic();
      this.micError = err.name === 'NotAllowedError' ? 'Windows is blocking the microphone. Turn it on in Windows Settings > Privacy > Microphone.' : 'Windows couldn\'t open the microphone. FL Studio\'s driver may be holding it.';
      return;
    }
    this.micError = '';
  }

  closeMic() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.context?.close();
    this.stream = null;
    this.context = null;
  }

  async stop() {
    this.on = false;
    clearInterval(this.timer);
    this.closeMic();
    this.lesson = null;
    this.sent = '';
    this.from = '';
    this.set('Off');
    await this.ae.voiceStop();
  }

  // Tell the listener what FL is doing.
  push() {
    const { playing, recording, tempo } = this.getState();
    const state = { playing: Boolean(playing || recording), recording: Boolean(recording), tempo: tempo || 0 };
    const key = JSON.stringify(state);
    if (key === this.sent) return;
    this.sent = key;
    this.ae.voiceState(state);
  }

  set(status) {
    if (status === this.status) return;
    this.status = status;
    this.onChange();
    clearTimeout(this.fade);
    if (this.on && !['Listening', 'Getting ready…'].includes(status)) this.fade = setTimeout(() => this.set('Listening'), 3500);
  }

  async event(e) {
    if (!this.on) return;
    if (e.t === 'failed') {
      this.error = `Listening stopped: ${e.error}`;
      await this.stop();
    } else if (e.t === 'source') {
      this.from = e.from;
      this.onChange();
    } else if (e.t === 'kind') {
      if (e.kind !== 'talking') this.set(SHOW[e.kind]);
    } else if (e.t === 'said') await this.said(e);
  }

  async said(e) {
    if (e.raw === null) {
      this.set(SHOW[e.kind] || SHOW.someone);
      return;
    }
    const now = this.getState();
    const d = decide({ kind: e.kind, raw: e.raw, seconds: e.seconds, recording: e.during.recording || now.recording, waiting: now.waiting, talking: Date.now() < this.until && !e.during.playing });
    if (d.do === 'wake') {
      this.until = Date.now() + FOLLOW_UP;
      this.set('Yes?');
      return;
    }
    // Without the name it has to be plainly a studio request, or it was for someone else.
    if (d.do === 'ignore' || (d.why === 'conversation' && !(await this.understood(d.text)))) {
      this.set(SHOW[d.why] || SHOW.someone);
      return;
    }
    this.heard = d.text;
    this.set('Heard you');
    await this.tell(d.text);
    this.until = Date.now() + FOLLOW_UP;
  }

  // ---- teaching it your voice ---------------------------------------------------

  async teach(kind, seconds = 12) {
    this.lesson = { kind, left: seconds };
    await this.ae.voiceLesson({ kind, on: true });
    this.onChange();
    return new Promise((resolve) => {
      const tick = setInterval(async () => {
        if (!this.lesson) { clearInterval(tick); resolve(null); return; }
        this.lesson.left -= 1;
        this.onChange();
        if (this.lesson.left > 0) return;
        clearInterval(tick);
        this.lesson = null;
        const got = await this.ae.voiceLesson({ kind, on: false });
        this.onChange();
        resolve(got?.rows || []);
      }, 1000);
    });
  }
}
