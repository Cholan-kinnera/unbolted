// Sound design, synthesised live with the Web Audio API: no audio files to
// download or license, and nothing for the security policy to allow.
//
//   whoosh(s)      soft air sweep for scene changes (filtered noise, panned)
//   rev(opts)      inline-four blip: idle, rev to ~5,000 rpm, settle.
//                  { away: true } pans it off to the left and fades it, for
//                  the landing page where the bike rides out of frame
//   tick(lit)      indicator relay click (tick when the lamp lights, tock off)
//   setNight(on)   crossfade the studio bed to a night bed (wind, crickets)
//   setRoad(on)    swap the studio pad for a faint street bed (distant city hum)
//   engine         the live engine for Road mode: a recorded cold start and
//                  idle, handing over to an AudioWorklet that follows rpm,
//                  throttle and ignition in real time as the revs climb
//
// Everything runs through a small shared room reverb and a gentle
// compressor, so the effects sit in one space instead of buzzing in your ear.
//
// Browsers only allow audio after a click, tap or key press, so nothing is
// created until then. The choice (on or off) is remembered per visitor;
// the default is on.
import workletUrl from './engine-worklet.js?url';
import coldStartUrl from './h2-cold-start.mp3?url';

const KEY = 'unbolted-sound';
const LEVEL = 0.85;

let ctx = null;
let master = null; // fades in/out, then into the bus
let bus = null; // dry + reverb mix into the compressor
let verb = null; // reverb send input
let enabled = localStorage.getItem(KEY) !== 'off';
let button = null;
let bed = null; // { studio, night } gain nodes
let nightOn = false;
let lastWhoosh = 0;
let noiseBuf = null;
let engineBuf = null;
let cricketTimer = 0;
let roadOn = false;

const now = () => ctx.currentTime;

function noise() {
  // 3 s of soft (pink-ish) noise, reused by every effect
  if (noiseBuf) return noiseBuf;
  const len = ctx.sampleRate * 3;
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  // Paul Kellet's economy pink filter
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
  }
  return noiseBuf;
}

function noiseSource(loop = false) {
  const s = ctx.createBufferSource();
  s.buffer = noise();
  s.loop = loop;
  return s;
}

function gain(v = 0, to = master) {
  const g = ctx.createGain();
  g.gain.value = v;
  if (to) g.connect(to);
  return g;
}

function filter(type, frequency, Q = 0.7) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = Q;
  return f;
}

// a node's output to the dry path at `dry` and to the reverb at `wet`
function send(node, dry = 1, wet = 0.2) {
  node.connect(gain(dry));
  if (wet > 0) node.connect(gain(wet, verb));
}

// ---------- output chain ----------
function buildOutput() {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -20;
  comp.knee.value = 14;
  comp.ratio.value = 3;
  comp.attack.value = 0.01;
  comp.release.value = 0.25;
  // take the sharp edge off the top end
  const shelf = filter('highshelf', 6500);
  shelf.gain.value = -5;
  comp.connect(shelf).connect(ctx.destination);

  bus = gain(1, comp);
  master = gain(0, bus);

  // room: a synthetic stereo impulse, ~1.8 s, darker as it decays
  const conv = ctx.createConvolver();
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 1.8);
  const ir = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const k = 0.55 - 0.45 * t; // one-pole lowpass that closes over time
      lp += k * (Math.random() * 2 - 1 - lp);
      d[i] = lp * Math.pow(1 - t, 3.2) * (i < sr * 0.008 ? i / (sr * 0.008) : 1);
    }
  }
  conv.buffer = ir;
  const verbIn = ctx.createGain();
  verbIn.gain.value = 1;
  const verbHp = filter('highpass', 180);
  const verbOut = gain(0.55, master);
  verbIn.connect(verbHp).connect(conv).connect(verbOut);
  verb = verbIn;
}

// ---------- ambient beds ----------
function startBeds() {
  // studio: a soft D-add9 pad (D3 A3 E4 F#4), each note two detuned
  // triangles, swelling on its own slow cycle so the chord keeps shifting
  const studio = gain(0, null);
  send(studio, 1, 0.7);
  const pad = filter('lowpass', 900, 0.3);
  pad.connect(studio);
  const notes = [[146.83, 0.5, 0.031], [220.0, 0.36, 0.047], [329.63, 0.2, 0.023], [369.99, 0.14, 0.039]];
  for (const [f, v, rate] of notes) {
    const vg = ctx.createGain();
    vg.gain.value = v * 0.6;
    vg.connect(pad);
    for (const cents of [-5, 5]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      o.detune.value = cents;
      const og = ctx.createGain();
      og.gain.value = 0.5;
      o.connect(og).connect(vg);
      o.start();
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rate;
    const depth = ctx.createGain();
    depth.gain.value = v * 0.4;
    lfo.connect(depth).connect(vg.gain);
    lfo.start(0, Math.random() * 10);
  }
  const breathe = ctx.createOscillator();
  breathe.frequency.value = 0.05;
  const bDepth = ctx.createGain();
  bDepth.gain.value = 250;
  breathe.connect(bDepth).connect(pad.frequency);
  breathe.start();
  const air = noiseSource(true);
  const airF = filter('lowpass', 420, 0.4);
  const airG = ctx.createGain();
  airG.gain.value = 0.12;
  air.connect(airF).connect(airG).connect(studio);
  air.start();

  // night: wind that rises and falls, and two crickets in the distance
  const night = gain(0, null);
  send(night, 1, 0.45);
  const wind = noiseSource(true);
  const windF = filter('bandpass', 360, 0.5);
  const windLp = filter('lowpass', 1400, 0.5);
  const windG = ctx.createGain();
  windG.gain.value = 0.6;
  wind.connect(windF).connect(windLp).connect(windG).connect(night);
  wind.start(0, 1.3);
  const gust = ctx.createOscillator();
  gust.frequency.value = 0.07;
  const gustDepth = ctx.createGain();
  gustDepth.gain.value = 0.35;
  gust.connect(gustDepth).connect(windG.gain);
  gust.start();
  const gustF = ctx.createGain();
  gustF.gain.value = 160;
  gust.connect(gustF).connect(windF.frequency);
  const crickets = [
    { freq: 4300, pan: -0.6, level: 0.03 },
    { freq: 4650, pan: 0.65, level: 0.02 },
  ].map(({ freq, pan, level }) => {
    const o = ctx.createOscillator();
    o.frequency.value = freq;
    const wob = ctx.createOscillator(); // a little warble, less like a beep
    wob.frequency.value = 37;
    const wobD = ctx.createGain();
    wobD.gain.value = 60;
    wob.connect(wobD).connect(o.frequency);
    wob.start();
    const g = ctx.createGain();
    g.gain.value = 0;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    o.connect(g).connect(p).connect(night);
    o.start();
    return { g, level, next: 0 };
  });
  // schedule chirps a little ahead: three or four pulses, then a pause
  cricketTimer = setInterval(() => {
    if (!nightOn) return;
    const t0 = now();
    for (const c of crickets) {
      if (c.next > t0 + 0.4) continue;
      let t = Math.max(c.next, t0 + 0.05);
      const pulses = 3 + (Math.random() < 0.4 ? 1 : 0);
      for (let i = 0; i < pulses; i++) {
        c.g.gain.setValueAtTime(0, t);
        c.g.gain.linearRampToValueAtTime(c.level, t + 0.008);
        c.g.gain.linearRampToValueAtTime(0, t + 0.032);
        t += 0.05;
      }
      c.next = t + 0.9 + Math.random() * 1.4;
    }
  }, 150);

  // outdoor (Road mode): a quiet street at night. Only a faint low hum of
  // the distant city, so the engine is what you hear
  const outdoor = gain(0, null);
  send(outdoor, 1, 0.2);
  const hum = noiseSource(true);
  const humF = filter('lowpass', 180, 0.5);
  hum.connect(humF).connect(outdoor);
  hum.start(0, 0.4);
  const drift = ctx.createOscillator();
  drift.frequency.value = 0.03;
  const driftD = ctx.createGain();
  driftD.gain.value = 60;
  drift.connect(driftD).connect(humF.frequency);
  drift.start();

  bed = { studio, night, outdoor };
  fadeBeds(3);
}

function fadeBeds(seconds) {
  if (!bed) return;
  const t = now();
  const levels = [
    [bed.studio, roadOn ? 0 : nightOn ? 0.008 : 0.045],
    [bed.night, nightOn ? (roadOn ? 0.035 : 0.2) : 0],
    [bed.outdoor, roadOn ? 0.03 : 0],
  ];
  for (const [g, v] of levels) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(v, t + seconds);
  }
}

// ---------- one-shot effects ----------

// a smooth bell for gain envelopes: rises over `rise` of the length, then
// falls away gently (no clicks, no hard peak)
function bell(n, rise) {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    c[i] = x < rise ? Math.sin((x / rise) * Math.PI * 0.5) ** 2 : Math.cos(((x - rise) / (1 - rise)) * Math.PI * 0.5) ** 2;
  }
  return c;
}

export function whoosh(strength = 1) {
  if (!ready()) return;
  const t = now();
  if (t - lastWhoosh < 0.6) return;
  lastWhoosh = t;
  const dur = 1.25;
  const src = noiseSource();
  const lp = filter('lowpass', 300, 0.6);
  const bp = filter('bandpass', 500, 0.8);
  const p = ctx.createStereoPanner();
  const g = gain(0, null);
  send(g, 1, 0.35);
  src.connect(lp).connect(bp).connect(p).connect(g);
  // the sweep peaks with the swell, then sinks, like air moving past
  lp.frequency.setValueAtTime(300, t);
  lp.frequency.exponentialRampToValueAtTime(2600, t + dur * 0.45);
  lp.frequency.exponentialRampToValueAtTime(380, t + dur);
  bp.frequency.setValueAtTime(380, t);
  bp.frequency.exponentialRampToValueAtTime(1100, t + dur * 0.45);
  bp.frequency.exponentialRampToValueAtTime(320, t + dur);
  const dir = Math.random() < 0.5 ? -1 : 1;
  p.pan.setValueAtTime(-0.5 * dir, t);
  p.pan.linearRampToValueAtTime(0.5 * dir, t + dur);
  const env = bell(64, 0.42).map((v) => v * 0.7 * strength);
  g.gain.setValueCurveAtTime(env, t, dur);
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.05);
}

// The engine is rendered sample by sample once, then replayed. An inline
// four fires twice per revolution (rpm / 30 pulses a second); each pulse is
// a short burst that rings through the exhaust's resonances. The four
// cylinders are never quite equal, which is what turns a buzz into a burble.
function renderEngine() {
  const sr = ctx.sampleRate;
  const dur = 2.9;
  const n = Math.floor(sr * dur);
  // [time s, rpm, throttle 0..1]
  const keys = [
    [0, 1150, 0.2], [0.25, 1180, 0.2], [0.34, 1500, 1], [0.8, 5200, 1],
    [0.92, 5000, 0.05], [1.55, 2500, 0.05], [2.25, 1180, 0.25], [2.9, 1150, 0.2],
  ];
  const smooth = (x) => x * x * (3 - 2 * x);
  let k = 0;
  const at = (t) => {
    while (k < keys.length - 2 && t > keys[k + 1][0]) k++;
    const [t0, r0, h0] = keys[k];
    const [t1, r1, h1] = keys[k + 1];
    const x = smooth(Math.min(1, Math.max(0, (t - t0) / (t1 - t0))));
    return [r0 + (r1 - r0) * x, h0 + (h1 - h0) * x];
  };
  // RBJ band-pass resonators (constant peak gain)
  const res = (f, Q) => {
    const w = (2 * Math.PI * f) / sr;
    const a = Math.sin(w) / (2 * Q);
    const a0 = 1 + a;
    return { b0: a / a0, b2: -a / a0, a1: (-2 * Math.cos(w)) / a0, a2: (1 - a) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
  };
  const run = (r, x) => {
    const y = r.b0 * x + r.b2 * r.x2 - r.a1 * r.y1 - r.a2 * r.y2;
    r.x2 = r.x1; r.x1 = x; r.y2 = r.y1; r.y1 = y;
    return y;
  };
  const pipe = [res(92, 2.2), res(240, 2.6), res(610, 2), res(1500, 1.4)];
  const pipeMix = [1, 0.7, 0.34, 0.12];
  const cyl = [1, 0.8, 0.92, 0.74];
  const buf = ctx.createBuffer(1, n, sr);
  const d = buf.getChannelData(0);
  let phase = 0, c = 0, amp = 0, age = 1, whine = 0, lpN = 0, peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const [rpm, thr] = at(t);
    phase += rpm / 30 / sr;
    if (phase >= 1) {
      phase -= 1;
      c = (c + 1) & 3;
      amp = cyl[c] * (0.3 + 0.7 * thr) * (0.88 + Math.random() * 0.24);
      age = 0;
    }
    // pulse: a fast knock plus a breathy tail
    const env = Math.exp(-age / 0.0018);
    lpN += 0.3 * (Math.random() * 2 - 1 - lpN);
    const ex = amp * env * (0.75 + 0.6 * lpN) + amp * Math.exp(-age / 0.006) * lpN * 0.25 * (0.3 + thr);
    age += 1 / sr;
    let y = 0;
    for (let j = 0; j < 4; j++) y += run(pipe[j], ex) * pipeMix[j] * (j > 1 ? 0.5 + thr : 1);
    // supercharger: a faint whine that climbs with the revs
    whine += (2 * Math.PI * rpm * 0.42) / sr;
    y += Math.sin(whine) * 0.006 * (rpm / 5200) ** 2 * (0.4 + 0.6 * thr);
    d[i] = y;
    peak = Math.max(peak, Math.abs(y));
  }
  // level, soft saturation, and fades at each end
  const fadeIn = sr * 0.06, fadeOut = sr * 0.6;
  for (let i = 0; i < n; i++) {
    let y = Math.tanh((d[i] / peak) * 1.6) / Math.tanh(1.6);
    if (i < fadeIn) y *= i / fadeIn;
    if (i > n - fadeOut) y *= (n - i) / fadeOut;
    d[i] = y;
  }
  return buf;
}

export function rev({ away = false } = {}) {
  if (!ready()) return;
  if (!engineBuf) engineBuf = renderEngine();
  const t = now();
  const src = ctx.createBufferSource();
  src.buffer = engineBuf;
  const hp = filter('highpass', 38, 0.7);
  const lp = filter('lowpass', 5200, 0.5);
  const p = ctx.createStereoPanner();
  const g = gain(0, null);
  send(g, 1, away ? 0.32 : 0.2);
  src.connect(hp).connect(lp).connect(p).connect(g);
  g.gain.setValueAtTime(0.5, t);
  if (away) {
    // rides out of frame to the left: pans off, gets quieter and darker
    p.pan.setValueAtTime(0, t + 0.35);
    p.pan.linearRampToValueAtTime(-0.85, t + 1.9);
    g.gain.setValueAtTime(0.5, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.03, t + 2.6);
    lp.frequency.setValueAtTime(5200, t + 0.8);
    lp.frequency.exponentialRampToValueAtTime(900, t + 2.6);
  }
  src.start(t);
}

export function tick(lit) {
  if (!ready()) return;
  const t = now();
  // relay: a short contact click and a small resonant body
  const src = noiseSource();
  const bp = filter('bandpass', lit ? 2800 : 2100, 5);
  const g = gain(0, null);
  send(g, 1, 0.12);
  src.connect(bp).connect(g);
  g.gain.setValueAtTime(lit ? 0.9 : 0.7, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.025);
  src.start(t, Math.random());
  src.stop(t + 0.035);
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.value = lit ? 1250 : 950;
  const og = gain(0);
  o.connect(og);
  og.gain.setValueAtTime(0.05, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
  o.start(t);
  o.stop(t + 0.05);
}

export function setNight(on) {
  nightOn = on;
  if (ctx) fadeBeds(on ? 2.4 : 1.6);
}

export function setRoad(on) {
  roadOn = on;
  if (ctx) fadeBeds(1.2);
}

// The H2's signature: snap the throttle shut from high revs and the
// supercharger's recirculation valve lets out a short, falling chirp.
export function chirp(strength = 1) {
  if (!ready()) return;
  const t = now();
  const dur = 0.28;
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(3900, t);
  o.frequency.exponentialRampToValueAtTime(1500, t + dur);
  const og = gain(0, null);
  send(og, 1, 0.25);
  o.connect(og);
  og.gain.setValueAtTime(0, t);
  og.gain.linearRampToValueAtTime(0.05 * strength, t + 0.015);
  og.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.start(t);
  o.stop(t + dur + 0.02);
  // the rush of air with it
  const src = noiseSource();
  const bp = filter('bandpass', 2600, 2.5);
  const ng = gain(0, null);
  send(ng, 1, 0.25);
  src.connect(bp).connect(ng);
  bp.frequency.setValueAtTime(3200, t);
  bp.frequency.exponentialRampToValueAtTime(1200, t + dur);
  ng.gain.setValueAtTime(0, t);
  ng.gain.linearRampToValueAtTime(0.35 * strength, t + 0.01);
  ng.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.start(t, Math.random());
  src.stop(t + dur + 0.02);
}

// ---------- live engine (Road mode) ----------
// The worklet file is served as-is (see engine-worklet.js). Until it is
// loaded, or where AudioWorklet is missing, engine.ready is false and the
// caller falls back to the pre-rendered rev().
let engineNode = null;
let engineOut = null;
let engineLoading = null;

// A recording of a real cold start (h2-cold-start.mp3): the starter motor
// from 0 s, the catch at 1.10 s, a flare, then a steady cold idle. It plays
// on START, and its idle loops for as long as the engine idles. A recording
// can't follow the throttle, so as the revs climb above idle it crossfades
// into the synthesised engine, and back as they fall.
const REC = { catch: 1.1, loopA: 7, loopB: 17.5, seam: 0.6, level: 0.42 };
let recBuf = null;
let recLoading = null;
let rec = null; // the playing recording: { src, g }
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function loadRecording() {
  recLoading ??= fetch(coldStartUrl)
    .then((r) => r.arrayBuffer())
    .then((b) => ctx.decodeAudioData(b))
    .then((buf) => { recBuf = seamless(buf); return true; })
    .catch(() => false);
  return recLoading;
}
// Blend the end of the idle loop into the audio just before its start, so
// jumping from loopB back to loopA has no seam to hear.
function seamless(buf) {
  const sr = buf.sampleRate;
  const A = Math.round(REC.loopA * sr), B = Math.min(Math.round(REC.loopB * sr), buf.length);
  const X = Math.round(REC.seam * sr);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < X; i++) {
      const k = (i / X) * Math.PI / 2; // equal-power
      d[B - X + i] = d[B - X + i] * Math.cos(k) + d[A - X + i] * Math.sin(k);
    }
  }
  REC.loopB = B / sr;
  return buf;
}
function startRecording() {
  const src = ctx.createBufferSource();
  src.buffer = recBuf;
  src.loop = true;
  src.loopStart = REC.loopA;
  src.loopEnd = REC.loopB;
  const g = gain(REC.level, null);
  send(g, 1, 0.1);
  src.connect(g);
  src.start();
  rec = { src, g };
}
function stopRecording() {
  const t = now();
  rec.g.gain.cancelScheduledValues(t);
  rec.g.gain.setTargetAtTime(0, t, 0.12);
  rec.src.stop(t + 0.9);
  rec = null;
}

export const engine = {
  get ready() { return !!engineNode && ready(); },
  // how long the starter should crank: the recording's, when it will play
  get crankTime() { return recBuf && ready() ? REC.catch : 0.85; },
  // load the worklet; resolves true when the engine can play
  async load() {
    if (ctx) loadRecording();
    if (engineNode) return true;
    if (!ctx || !ctx.audioWorklet) return false;
    engineLoading ??= ctx.audioWorklet.addModule(workletUrl).then(() => {
      engineNode = new AudioWorkletNode(ctx, 'unbolted-engine', { numberOfInputs: 0, outputChannelCount: [1] });
      const hp = filter('highpass', 32, 0.7);
      const lp = filter('lowpass', 6500, 0.5);
      engineOut = gain(0, null);
      send(engineOut, 1, 0.16);
      engineNode.connect(hp).connect(lp).connect(engineOut);
      return true;
    }).catch(() => false);
    return engineLoading;
  },
  // rpm, throttle 0..1, fire (combustion) 0/1, starter 0/1
  set({ rpm = 0, throttle = 0, fire = 0, starter = 0, cold = 0, phase = 'off', over = 0 }) {
    if (!engineNode) return;
    const t = now();
    if (phase === 'cranking' && !rec && recBuf && ready()) startRecording();
    if ((phase === 'stopping' || phase === 'off') && rec) stopRecording();
    let recMix = 0;
    if (rec) {
      recMix = 1 - smoothstep(250, 1400, over);
      rec.g.gain.setTargetAtTime(REC.level * recMix, t, 0.04);
      // a touch higher as the revs lift off idle, to meet the synth halfway
      rec.src.playbackRate.setTargetAtTime(1 + Math.min(over, 1500) / 1500 * 0.3, t, 0.05);
    }
    const P = engineNode.parameters;
    P.get('rpm').setTargetAtTime(rpm, t, 0.02);
    P.get('throttle').setTargetAtTime(throttle, t, 0.03);
    P.get('fire').setValueAtTime(fire, t);
    P.get('starter').setTargetAtTime(starter, t, 0.04);
    P.get('cold').setTargetAtTime(cold, t, 0.2);
    const level = (rpm > 30 || starter > 0 ? 0.75 : 0) * (1 - recMix);
    engineOut.gain.setTargetAtTime(level, t, level ? 0.05 : 0.25);
  },
};

// ---------- on / off ----------
function ready() {
  return enabled && ctx && ctx.state === 'running';
}

function unlock() {
  if (!enabled) return;
  if (!ctx) {
    ctx = new AudioContext();
    buildOutput();
    startBeds();
  }
  ctx.resume().then(() => {
    master.gain.cancelScheduledValues(now());
    master.gain.setValueAtTime(master.gain.value, now());
    master.gain.linearRampToValueAtTime(LEVEL, now() + 0.6);
    render();
  });
}

function setEnabled(on) {
  enabled = on;
  localStorage.setItem(KEY, on ? 'on' : 'off');
  if (on) unlock();
  else if (ctx) {
    master.gain.cancelScheduledValues(now());
    master.gain.setValueAtTime(master.gain.value, now());
    master.gain.linearRampToValueAtTime(0, now() + 0.3);
    setTimeout(() => !enabled && ctx.suspend(), 350);
  }
  render();
}

function render() {
  if (!button) return;
  const playing = enabled && ctx?.state === 'running';
  button.classList.toggle('is-on', playing);
  button.classList.toggle('is-armed', enabled && !playing); // on, waiting for a first click
  button.setAttribute('aria-pressed', String(enabled));
  button.setAttribute('aria-label', enabled ? 'Sound on. Turn sound off' : 'Sound off. Turn sound on');
  button.title = enabled ? (playing ? 'Mute' : 'Sound on: click anywhere to start') : 'Unmute';
}

export function initSound(btn) {
  button = btn;
  render();
  btn?.addEventListener('click', () => {
    // first press while armed starts the sound rather than muting it
    if (enabled && (!ctx || ctx.state !== 'running')) unlock();
    else setEnabled(!enabled);
  });
  const first = (e) => {
    if (btn && e.target instanceof Node && btn.contains(e.target)) return;
    unlock();
  };
  // iOS only counts touchend and click as a gesture that may start audio
  for (const type of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(type, first, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!ctx || !enabled) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume().then(render);
  });
  addEventListener('pagehide', () => { clearInterval(cricketTimer); });
}

// development only: lets the browser console measure levels
if (import.meta.env.DEV) window.__sound = { get ctx() { return ctx; }, get master() { return master; }, whoosh, rev, tick, chirp, setNight, setRoad, engine, renderEngine: () => renderEngine() };
