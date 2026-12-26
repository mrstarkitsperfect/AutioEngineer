// Hands the microphone to the app in tenth-of-a-second pieces.
class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(Math.round(sampleRate / 10));
    this.at = 0;
  }

  process([input]) {
    const x = input[0];
    if (!x) return true;
    for (const v of x) {
      this.buffer[this.at++] = v;
      if (this.at === this.buffer.length) {
        this.port.postMessage(this.buffer);
        this.at = 0;
      }
    }
    return true;
  }
}
registerProcessor('ae-mic', Mic);
