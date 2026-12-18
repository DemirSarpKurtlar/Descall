// Test-only AudioWorklet: passes audio through and, when told, blocks the
// audio render thread once for `ms` (a GC pause / slow worklet stand-in).
class Stall extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pending = 0;
    this.port.onmessage = (e) => { this.pending = Number(e.data) || 0; };
  }
  process(inputs, outputs) {
    if (this.pending > 0) {
      const until = Date.now() + this.pending;
      this.pending = 0;
      while (Date.now() < until) { /* spin */ }
    }
    const i = inputs[0]; const o = outputs[0];
    if (i && o) for (let c = 0; c < Math.min(i.length, o.length); c += 1) o[c].set(i[c]);
    return true;
  }
}
registerProcessor("descall-test-stall", Stall);
