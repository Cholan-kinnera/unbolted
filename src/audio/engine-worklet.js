// Real-time engine for Road mode, on the audio thread. The same model as the
// pre-rendered rev in sound.js, made continuous so it follows the throttle:
//
//  - an inline four fires twice per revolution: rpm / 30 pulses a second
//  - each pulse is a short knock with a breathy tail; the four cylinders are
//    never quite equal, which turns a buzz into a burble
//  - the pulses ring through four exhaust-pipe resonances
//  - a faint supercharger whine climbs with the revs
//  - `fire` 0 means no combustion (ignition off, or the rev limiter cutting):
//    the engine still turns, so you hear soft compression pulses, and at high
//    revs the odd unburnt pulse pops in the pipe
//  - `starter` adds the starter motor's whine while it cranks
//
// Kept self-contained (no imports) so it can be loaded as one plain file.

class Res {
  constructor(sr, f, Q) {
    const w = (2 * Math.PI * f) / sr;
    const a = Math.sin(w) / (2 * Q);
    const a0 = 1 + a;
    this.b0 = a / a0; this.b2 = -a / a0; this.a1 = (-2 * Math.cos(w)) / a0; this.a2 = (1 - a) / a0;
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  run(x) {
    const y = this.b0 * x + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

const CYL = [1, 0.8, 0.92, 0.74];
const MIX = [1, 0.7, 0.34, 0.12];

class Engine extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 0, minValue: 0, maxValue: 16000, automationRate: 'k-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'fire', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'starter', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'cold', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    const sr = sampleRate;
    this.pipe = [new Res(sr, 92, 2.2), new Res(sr, 240, 2.6), new Res(sr, 610, 2), new Res(sr, 1500, 1.4)];
    this.dc = 0;
    this.rpm = 0; this.thr = 0; this.fire = 0; this.starter = 0;
    this.phase = 0; this.cyl = 0; this.amp = 0; this.age = 1; this.tail = 0.006;
    this.lpN = 0; this.whine = 0; this.motor = 0;
  }

  process(_inputs, outputs, p) {
    const out = outputs[0][0];
    if (!out) return true;
    const n = out.length;
    const sr = sampleRate;
    // per-block targets, eased per sample so nothing steps or clicks
    const tRpm = p.rpm[0], tThr = p.throttle[0], tFire = p.fire[0], tSt = p.starter[0];
    const cold = p.cold[0];
    const k = 1 - Math.exp(-1 / (sr * 0.012));
    const kf = 1 - Math.exp(-1 / (sr * 0.004));
    for (let i = 0; i < n; i++) {
      this.rpm += (tRpm - this.rpm) * k;
      this.thr += (tThr - this.thr) * k;
      this.fire += (tFire - this.fire) * kf;
      this.starter += (tSt - this.starter) * k;
      const rpm = this.rpm;
      let y = 0;
      if (rpm > 40) {
        this.phase += rpm / 30 / sr;
        if (this.phase >= 1) {
          this.phase -= 1;
          this.cyl = (this.cyl + 1) & 3;
          const burn = this.fire;
          // combustion vs. motoring (compression only)
          // a cold engine fires unevenly: wider pulse-to-pulse spread, the odd weak one
          const spread = 0.24 + cold * 0.4;
          let a = CYL[this.cyl] * ((0.3 + 0.7 * this.thr) * burn + 0.16 * (1 - burn)) * (1 - spread / 2 + Math.random() * spread);
          if (cold > 0.2 && burn > 0.5 && Math.random() < cold * 0.06) a *= 0.35;
          this.tail = 0.006;
          // limiter / overrun pops: the odd unburnt pulse lights in the pipe
          if (burn < 0.5 && rpm > 3500 && Math.random() < 0.22) { a = 1.3 + Math.random() * 0.5; this.tail = 0.014; }
          this.amp = a;
          this.age = 0;
        }
        const env = Math.exp(-this.age / 0.0018);
        this.lpN += 0.3 * (Math.random() * 2 - 1 - this.lpN);
        const ex = this.amp * env * (0.75 + 0.6 * this.lpN) + this.amp * Math.exp(-this.age / this.tail) * this.lpN * 0.25 * (0.3 + this.thr);
        this.age += 1 / sr;
        for (let j = 0; j < 4; j++) y += this.pipe[j].run(ex) * MIX[j] * (j > 1 ? 0.5 + this.thr : 1);
        // supercharger: the impeller spins far faster than the crank, a
        // whistle that climbs with the revs and is loudest under load
        this.whine += (2 * Math.PI * rpm * 0.3) / sr;
        if (this.whine > 6.283185307) this.whine -= 6.283185307;
        const sc = Math.min(1, (rpm / 11500) ** 1.6) * (0.35 + 0.65 * this.thr);
        y += (Math.sin(this.whine) + 0.35 * Math.sin(this.whine * 2)) * 0.07 * sc;
      } else {
        for (let j = 0; j < 4; j++) y += this.pipe[j].run(0) * MIX[j];
      }
      // starter motor: a whine that rises as it spins up, chopped by compression
      if (this.starter > 0.001) {
        this.motor += (2 * Math.PI * (520 + rpm * 1.6)) / sr;
        if (this.motor > 6.283185307) this.motor -= 6.283185307;
        const chop = 0.6 + 0.4 * Math.cos(this.phase * 6.283185307);
        y += (Math.sin(this.motor) * 0.6 + Math.sin(this.motor * 2.01) * 0.25) * 0.08 * this.starter * chop;
      }
      // remove DC, then soft saturation
      this.dc += 0.0008 * (y - this.dc);
      out[i] = Math.tanh((y - this.dc) * 2.2) * 0.8;
    }
    return true;
  }
}

registerProcessor('unbolted-engine', Engine);
