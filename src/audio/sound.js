// Sound design, synthesised live with the Web Audio API: no audio files to
// download or license, and nothing for the security policy to allow.
//
//   whoosh()      air rush for scene changes (filtered noise sweep, panned)
//   rev()         inline-four blip: idle, rev to ~4,500 rpm, settle
//   tick(lit)     indicator relay click (tick when the lamp lights, tock off)
//   setNight(on)  crossfade the calm studio bed to a night bed (wind, crickets)
//
// Browsers only allow audio after a click, tap or key press, so nothing is
// created until then. The choice (on or off) is remembered per visitor;
// the default is on.
const KEY = 'unbolted-sound';
const LEVEL = 0.9;

let ctx = null;
let master = null;
let enabled = localStorage.getItem(KEY) !== 'off';
let button = null;
let bed = null; // { studio, night } gain nodes
let nightOn = false;
let lastWhoosh = 0;
let noiseBuf = null;
let cricketTimer = 0;

const now = () => ctx.currentTime;

function noise() {
  // 2 s of brown-ish noise, reused by every effect
  if (noiseBuf) return noiseBuf;
  const len = ctx.sampleRate * 2;
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.035 * w) / 1.035; // brown: soft, no hiss
    d[i] = last * 3.2 * 0.6 + w * 0.4 * 0.25;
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
  g.connect(to);
  return g;
}

function filter(type, frequency, Q = 0.7) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = Q;
  return f;
}

// ---------- ambient beds ----------
function startBeds() {
  // studio: a quiet open fifth (A2, E3) under a slowly breathing filter, plus air
  const studio = gain(0);
  const pad = filter('lowpass', 700, 0.5);
  pad.connect(studio);
  for (const [f, v] of [[110, 0.5], [164.81, 0.35], [220.4, 0.12]]) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const og = ctx.createGain();
    og.gain.value = v;
    o.connect(og).connect(pad);
    o.start();
  }
  const breathe = ctx.createOscillator();
  breathe.frequency.value = 0.07;
  const depth = ctx.createGain();
  depth.gain.value = 260;
  breathe.connect(depth).connect(pad.frequency);
  breathe.start();
  const air = noiseSource(true);
  const airF = filter('lowpass', 260);
  const airG = ctx.createGain();
  airG.gain.value = 0.25;
  air.connect(airF).connect(airG).connect(studio);
  air.start();

  // night: wind that rises and falls, and two crickets
  const night = gain(0);
  const wind = noiseSource(true);
  const windF = filter('bandpass', 380, 0.6);
  const windG = ctx.createGain();
  windG.gain.value = 0.55;
  wind.connect(windF).connect(windG).connect(night);
  wind.start(0, 0.7);
  const gust = ctx.createOscillator();
  gust.frequency.value = 0.09;
  const gustDepth = ctx.createGain();
  gustDepth.gain.value = 0.35;
  gust.connect(gustDepth).connect(windG.gain);
  gust.start();
  const gustF = ctx.createGain();
  gustF.gain.value = 180;
  gust.connect(gustF).connect(windF.frequency);
  const crickets = [
    { freq: 4350, pan: -0.55, level: 0.05 },
    { freq: 4720, pan: 0.6, level: 0.032 },
  ].map(({ freq, pan, level }) => {
    const o = ctx.createOscillator();
    o.frequency.value = freq;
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
        c.g.gain.linearRampToValueAtTime(c.level, t + 0.006);
        c.g.gain.linearRampToValueAtTime(0, t + 0.028);
        t += 0.048;
      }
      c.next = t + 0.7 + Math.random() * 1.1;
    }
  }, 150);

  bed = { studio, night };
  fadeBeds(2.5);
}

function fadeBeds(seconds) {
  if (!bed) return;
  const t = now();
  for (const [g, v] of [[bed.studio, nightOn ? 0.012 : 0.05], [bed.night, nightOn ? 0.22 : 0]]) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(v, t + seconds);
  }
}

// ---------- one-shot effects ----------
export function whoosh(strength = 1) {
  if (!ready()) return;
  const t = now();
  if (t - lastWhoosh < 0.45) return;
  lastWhoosh = t;
  const src = noiseSource();
  const bp = filter('bandpass', 260, 1.1);
  const p = ctx.createStereoPanner();
  const g = gain(0);
  src.connect(bp).connect(p).connect(g);
  const dur = 0.95;
  bp.frequency.setValueAtTime(240, t);
  bp.frequency.exponentialRampToValueAtTime(1900, t + dur * 0.45);
  bp.frequency.exponentialRampToValueAtTime(380, t + dur);
  const dir = Math.random() < 0.5 ? -1 : 1;
  p.pan.setValueAtTime(-0.6 * dir, t);
  p.pan.linearRampToValueAtTime(0.6 * dir, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(1.0 * strength, t + dur * 0.42);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  src.start(t, Math.random());
  src.stop(t + dur + 0.05);
}

export function rev() {
  if (!ready()) return;
  const t = now();
  const dur = 2.6;
  // inline-four, four-stroke: two firings per revolution, so fire = rpm / 30
  const rpm = (r) => r / 30;
  const out = gain(0);
  const lp = filter('lowpass', 320, 1.4);
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const x = (i / 1023) * 2 - 1;
    curve[i] = Math.tanh(x * 3.2);
  }
  shaper.curve = curve;
  shaper.oversample = '2x';
  shaper.connect(lp).connect(out);

  const fire = [[0, 1150], [0.22, 1250], [0.75, 4600], [1.1, 3200], [2.2, 1200]];
  const oscs = [['sawtooth', 1, 0.5], ['square', 0.5, 0.3], ['sawtooth', 2.005, 0.18]].map(([type, mult, level]) => {
    const o = ctx.createOscillator();
    o.type = type;
    const og = ctx.createGain();
    og.gain.value = level;
    o.connect(og).connect(shaper);
    o.frequency.setValueAtTime(rpm(fire[0][1]) * mult, t);
    for (const [at, r] of fire.slice(1)) o.frequency.exponentialRampToValueAtTime(rpm(r) * mult, t + at);
    o.start(t);
    o.stop(t + dur);
    return o;
  });
  // exhaust rasp: noise pulsed at the firing rate
  const rasp = noiseSource();
  const raspF = filter('bandpass', 900, 0.9);
  const raspG = ctx.createGain();
  raspG.gain.value = 0;
  rasp.connect(raspF).connect(raspG).connect(lp);
  const am = ctx.createGain();
  am.gain.value = 0.35;
  oscs[0].connect(am).connect(raspG.gain);
  rasp.start(t);
  rasp.stop(t + dur);

  for (const [at, f] of [[0, 300], [0.22, 340], [0.75, 2200], [1.1, 1100], [2.2, 380]]) {
    if (at === 0) lp.frequency.setValueAtTime(f, t);
    else lp.frequency.exponentialRampToValueAtTime(f, t + at);
  }
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(0.1, t + 0.12);
  out.gain.linearRampToValueAtTime(0.22, t + 0.75);
  out.gain.linearRampToValueAtTime(0.13, t + 1.3);
  out.gain.exponentialRampToValueAtTime(0.0008, t + dur);
}

export function tick(lit) {
  if (!ready()) return;
  const t = now();
  // relay: a short contact click and a small resonant body
  const src = noiseSource();
  const bp = filter('bandpass', lit ? 3200 : 2300, 6);
  const g = gain(0);
  src.connect(bp).connect(g);
  g.gain.setValueAtTime(0.55, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
  src.start(t, Math.random());
  src.stop(t + 0.04);
  const o = ctx.createOscillator();
  o.frequency.value = lit ? 1650 : 1250;
  const og = gain(0);
  o.connect(og);
  og.gain.setValueAtTime(0.09, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
  o.start(t);
  o.stop(t + 0.05);
}

export function setNight(on) {
  nightOn = on;
  if (ctx) fadeBeds(on ? 2.4 : 1.6);
}

// ---------- on / off ----------
function ready() {
  return enabled && ctx && ctx.state === 'running';
}

function unlock() {
  if (!enabled) return;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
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
    if (btn && btn.contains(e.target)) return;
    unlock();
  };
  // iOS only counts touchend and click as a gesture that may start audio
  for (const type of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(type, first, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!ctx || !enabled) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume().then(render);
  });
  addEventListener('pagehide', () => clearInterval(cricketTimer));
}

// development only: lets the browser console measure levels
if (import.meta.env.DEV) window.__sound = { get ctx() { return ctx; }, get master() { return master; }, whoosh, rev, tick, setNight };
