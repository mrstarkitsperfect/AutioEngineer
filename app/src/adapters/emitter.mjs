export class Emitter {
  constructor() {
    this.handlers = {};
  }
  on(event, cb) {
    (this.handlers[event] ||= []).push(cb);
    return () => {
      this.handlers[event] = this.handlers[event].filter((h) => h !== cb);
    };
  }
  emit(event, data) {
    for (const cb of this.handlers[event] || []) cb(data);
  }
}
