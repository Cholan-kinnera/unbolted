// Road mode controls: the switchgear HUD, the tachometer and the engine
// model. Parked for now, in neutral: the throttle only revs the engine.
// (A riding mode would add gear, speed and a moving road here; the state
// already has room for them.)
//
//   off --START--> cranking (starter, ~0.85 s) --> running --START--> stopping --> off
//
// While running, rpm chases a target set by the throttle, rising quickly
// and falling more slowly, like a real flywheel. At the limit the ignition
// cuts in short stutters, so the needle bounces and the pipe pops.

import { el } from '../ui/el.js';

const IDLE = 1150;
const LIMIT = 11500;
const MAX = 14000;
const CRANK = 260;

const KEYS = { throttle: ['Space', 'KeyW', 'ArrowUp'], start: ['KeyE'], left: ['KeyQ'], right: ['KeyR'], head: ['KeyH'], hazard: ['KeyZ'] };

const svgNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}, ...kids) {
  const n = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
}
const icon = (paths) => {
  const s = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  s.innerHTML = paths;
  return s;
};

// tacho geometry: 270° sweep from bottom-left, clockwise
const CX = 100, CY = 100, R = 82;
const ang = (v) => 135 + (270 * Math.min(v, MAX)) / MAX;
const pt = (a, r) => [CX + r * Math.cos((a * Math.PI) / 180), CY + r * Math.sin((a * Math.PI) / 180)];
function arc(v0, v1, r) {
  const [x0, y0] = pt(ang(v0), r);
  const [x1, y1] = pt(ang(v1), r);
  const large = ang(v1) - ang(v0) > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function buildTacho() {
  const s = svg('svg', { viewBox: '0 0 200 200', class: 'rd-tacho-svg', 'aria-hidden': 'true' });
  s.append(svg('circle', { cx: CX, cy: CY, r: 96, class: 'rd-face' }));
  s.append(svg('path', { d: arc(0, MAX, R), class: 'rd-scale' }));
  s.append(svg('path', { d: arc(LIMIT, MAX, R), class: 'rd-red' }));
  for (let v = 0; v <= MAX; v += 500) {
    const major = v % 1000 === 0;
    const [x0, y0] = pt(ang(v), R - (major ? 10 : 5));
    const [x1, y1] = pt(ang(v), R);
    s.append(svg('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: major ? 'rd-tick rd-major' : 'rd-tick' + (v >= LIMIT ? ' rd-tick-red' : '') }));
    if (major && v % 2000 === 0) {
      const [lx, ly] = pt(ang(v), R - 22);
      s.append(svg('text', { x: lx, y: ly + 4, class: 'rd-num' + (v >= LIMIT ? ' rd-num-red' : '') }, String(v / 1000)));
    }
  }
  const sweep = svg('path', { d: arc(0, 1, R - 2), class: 'rd-sweep' });
  s.append(sweep);
  const needle = svg('g', { class: 'rd-needle' }, svg('line', { x1: CX - 10, y1: CY, x2: CX + R - 6, y2: CY }), svg('circle', { cx: CX, cy: CY, r: 6 }));
  s.append(needle);
  return { s, needle, sweep };
}

export function createRide({ mount, sound, actions, reduced = false }) {
  const state = {
    phase: 'off', // off | cranking | running | stopping
    rpm: 0,
    throttle: 0, // the grip, eased
    want: 0, // where the rider is holding it
    cut: 0, // limiter cut time left (s)
    headlight: 1, // 0 off, 1 low, 2 high
    blink: 'off', // off | left | right | hazard
    gear: 0, speed: 0, // reserved for a riding mode
  };
  let t = 0, phaseT = 0, limitFlash = 0, blipCool = 0, prevThr = 0, lastRpm = 0, roll = 0, rollV = 0;
  let held = false, heldBy = null, dragFrom = 0;
  // engine temperature: 1 = stone cold. It warms while running and cools
  // slowly while off, so a quick restart is a warm one
  let cold = 1;
  let peakThr = 0, peakRpm = 0;

  // ---------- HUD ----------
  const btn = (act, label, iconPaths, extra = '') => {
    const b = el('button', { class: `rd-btn ${extra}`, type: 'button', 'data-act': act, 'aria-label': label, title: label });
    if (iconPaths) b.append(icon(iconPaths));
    return b;
  };
  const headBtn = btn('head', 'Headlight', '<path d="M14 6c4 0 7 2.7 7 6s-3 6-7 6c-1.2 0-2-.6-2-1.5v-9C12 6.6 12.8 6 14 6z"/><path d="M9 8H3M9 12H3M9 16H3"/>', 'rd-head');
  const headTxt = el('span', { class: 'rd-btn-txt' }, 'LO');
  headBtn.append(headTxt);
  const leftBtn = btn('left', 'Left indicator', '<path d="M10 6 4 12l6 6M4 12h16"/>');
  const hazBtn = btn('hazard', 'Hazard lights', '<path d="M12 4 3 19h18L12 4z"/><path d="M12 9.5 8 16.5h8l-4-7z"/>');
  const rightBtn = btn('right', 'Right indicator', '<path d="m14 6 6 6-6 6M20 12H4"/>');
  const startBtn = el('button', { class: 'rd-btn rd-start', type: 'button', 'data-act': 'start', 'aria-label': 'Engine start', title: 'Start / stop the engine (E)' },
    el('span', { class: 'rd-start-ring' }), el('span', { class: 'rd-start-txt' }, 'START'));
  const thrFill = el('span', { class: 'rd-thr-fill' });
  const thrBtn = el('button', { class: 'rd-throttle', type: 'button', 'aria-label': 'Throttle: press and hold', title: 'Throttle: hold (Space). Drag down for part throttle' },
    thrFill, el('span', { class: 'rd-thr-grip' }), el('span', { class: 'rd-thr-txt' }, 'THROTTLE'));

  const tacho = buildTacho();
  const rpmTxt = el('b', { class: 'rd-rpm' }, '0');
  const gearTxt = el('span', { class: 'rd-gear' }, 'N');
  const lampL = el('i', { class: 'rd-lamp rd-lamp-l' });
  const lampR = el('i', { class: 'rd-lamp rd-lamp-r' });
  const lampHi = el('i', { class: 'rd-lamp rd-lamp-hi' });
  const limitTxt = el('span', { class: 'rd-limit' }, 'LIMIT');
  const hintTxt = el('span', { class: 'rd-hint' }, 'Press START');
  const tachoBox = el('div', { class: 'rd-tacho', role: 'img', 'aria-label': 'Tachometer' },
    tacho.s,
    el('div', { class: 'rd-centre' }, el('div', { class: 'rd-lamps' }, lampL, lampHi, lampR), gearTxt, rpmTxt, el('small', {}, '× 1000 r/min'), limitTxt, hintTxt));

  const ui = el('div', { class: 'ride', id: 'ride', hidden: '' },
    el('div', { class: 'rd-cluster rd-left', role: 'group', 'aria-label': 'Left switchgear' }, headBtn, leftBtn, hazBtn),
    tachoBox,
    el('div', { class: 'rd-cluster rd-right', role: 'group', 'aria-label': 'Right switchgear' }, rightBtn, startBtn, thrBtn),
    el('p', { class: 'rd-keys' }, 'Space throttle · E start · Q / R indicators · H lights · Z hazards'));
  mount.append(ui);

  // ---------- actions ----------
  function start() {
    if (state.phase === 'off' || state.phase === 'stopping') {
      sound.unlock?.();
      state.phase = 'cranking';
      phaseT = 0;
    } else {
      state.phase = 'stopping';
      phaseT = 0;
      actions.puff(0.3);
    }
  }
  function blink(mode) {
    const next = state.blink === mode ? 'off' : mode;
    actions.setBlink(next); // showroom drives the lamps and calls syncBlink
  }
  function cycleHead() {
    state.headlight = (state.headlight + 1) % 3;
    actions.setHighBeam(state.headlight === 2);
    render();
  }
  function act(a) {
    if (a === 'start') start();
    else if (a === 'left') blink('left');
    else if (a === 'right') blink('right');
    else if (a === 'hazard') blink('hazard');
    else if (a === 'head') cycleHead();
    render();
  }
  for (const b of ui.querySelectorAll('[data-act]')) b.addEventListener('click', () => act(b.dataset.act));

  // throttle: hold for full; drag down while holding for part throttle
  thrBtn.addEventListener('pointerdown', (e) => {
    thrBtn.setPointerCapture(e.pointerId);
    held = true; heldBy = 'pointer'; dragFrom = e.clientY;
    state.want = 1;
    e.preventDefault();
  });
  thrBtn.addEventListener('pointermove', (e) => {
    if (heldBy !== 'pointer') return;
    state.want = Math.min(1, Math.max(0.12, 1 - (e.clientY - dragFrom) / 140));
  });
  const release = () => { if (heldBy === 'pointer') { held = false; heldBy = null; state.want = 0; } };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) thrBtn.addEventListener(ev, release);
  thrBtn.addEventListener('contextmenu', (e) => e.preventDefault());

  let active = false;
  const onKey = (e) => {
    if (!active || e.repeat && !KEYS.throttle.includes(e.code)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (KEYS.throttle.includes(e.code)) {
      e.preventDefault();
      if (e.type === 'keydown') { held = true; heldBy = 'key'; state.want = 1; }
      else if (heldBy === 'key') { held = false; heldBy = null; state.want = 0; }
      return;
    }
    if (e.type !== 'keydown') return;
    for (const [a, codes] of Object.entries(KEYS)) if (codes.includes(e.code)) { e.preventDefault(); act(a); }
  };
  addEventListener('keydown', onKey);
  addEventListener('keyup', onKey);
  addEventListener('blur', () => { held = false; heldBy = null; state.want = 0; });

  // ---------- render ----------
  function render() {
    const on = state.phase === 'running' || state.phase === 'cranking';
    startBtn.classList.toggle('is-on', on);
    startBtn.querySelector('.rd-start-txt').textContent = on ? 'STOP' : 'START';
    startBtn.setAttribute('aria-label', on ? 'Engine stop' : 'Engine start');
    headTxt.textContent = ['OFF', 'LO', 'HI'][state.headlight];
    headBtn.classList.toggle('is-on', state.headlight > 0);
    headBtn.setAttribute('aria-label', `Headlight: ${['off', 'low beam', 'high beam'][state.headlight]}`);
    for (const [b, m] of [[leftBtn, 'left'], [rightBtn, 'right'], [hazBtn, 'hazard']]) {
      b.classList.toggle('is-on', state.blink === m);
      b.setAttribute('aria-pressed', String(state.blink === m));
    }
    lampHi.classList.toggle('is-on', on && state.headlight === 2);
    tachoBox.classList.toggle('is-off', !on);
    hintTxt.textContent = state.phase === 'off' ? 'Press START' : '';
  }
  render();

  // ---------- engine model ----------
  function update(dt) {
    dt = Math.min(dt, 0.05);
    t += dt;
    phaseT += dt;
    blipCool -= dt;
    // the grip opens like a twist, and snaps shut when let go
    const want = state.phase === 'running' ? state.want : 0;
    state.throttle += (want - state.throttle) * Math.min(1, dt * (want > state.throttle ? 9 : 14));
    const thr = state.throttle;
    let fire = 0, starter = 0;
    let base = 0; // what the engine would run at with the throttle shut

    if (state.phase === 'off') {
      state.rpm = Math.max(0, state.rpm - 3000 * dt);
      cold = Math.min(1, cold + dt / 120);
    } else if (state.phase === 'cranking') {
      starter = 1;
      state.rpm += (CRANK - state.rpm) * Math.min(1, dt * 6);
      // as long as the recorded starter runs, when there is one
      if (phaseT > (sound.engine.crankTime ?? 0.85)) {
        state.phase = 'running';
        phaseT = 0;
        actions.puff(1 + cold * 0.6);
        render();
      }
    } else if (state.phase === 'running') {
      // the catch: a flare, then a high cold idle (~1,900 rpm when cold)
      // that settles toward 1,150 as the engine warms
      cold = Math.max(0, cold - dt / 20);
      const flare = (1000 + 1200 * cold) * Math.exp(-phaseT * 2.4) * Math.min(1, phaseT / 0.12);
      base = IDLE + 750 * cold + flare;
      const target = base + thr * (LIMIT + 500 - IDLE);
      if (state.cut > 0) {
        state.cut -= dt;
        state.rpm -= 5200 * dt;
      } else {
        fire = 1;
        if (target > state.rpm) state.rpm += Math.min(target - state.rpm, (1800 + 10500 * thr) * dt);
        else state.rpm -= Math.min(state.rpm - target, (3800 + state.rpm * 0.55) * dt);
        if (state.rpm >= LIMIT) {
          state.cut = 0.06 + Math.random() * 0.03;
          limitFlash = 0.3;
          if (Math.random() < 0.35) actions.puff(0.25);
        }
      }
      // snap shut from high revs: the supercharger chirps
      peakThr = Math.max(peakThr * Math.exp(-dt * 3), thr);
      peakRpm = Math.max(peakRpm * Math.exp(-dt * 2), state.rpm);
      if (thr < 0.15 && peakThr > 0.6 && peakRpm > 5500) {
        actions.chirp?.(Math.min(1, peakRpm / LIMIT));
        peakThr = 0;
        peakRpm = 0;
      }
      // a hard blip from low revs: a puff from the pipe
      if ((thr - prevThr) / dt > 2.5 && thr > 0.3 && state.rpm < 7000 && blipCool <= 0) {
        actions.puff(0.45);
        blipCool = 0.6;
      }
    } else if (state.phase === 'stopping') {
      state.rpm -= (900 + state.rpm * 0.9) * dt;
      if (state.rpm <= 0) { state.rpm = 0; state.phase = 'off'; render(); }
    }
    prevThr = thr;
    const lump = state.phase === 'running' && thr < 0.05 ? Math.sin(t * 7.3) * 18 + Math.sin(t * 2.1) * 24 : 0;
    const rpm = Math.max(0, state.rpm + lump);
    // `over`: how far the revs are above idle; the recorded idle hands over
    // to the synthesised engine as it climbs
    const over = state.phase === 'running' ? Math.max(0, rpm - base) : 0;
    sound.engine.set({ rpm, throttle: thr, fire, starter, cold, phase: state.phase, over });

    // the bike rocks against the crank's torque on a blip, then settles
    const accel = (rpm - lastRpm) / Math.max(dt, 1e-3) / 20000;
    lastRpm = rpm;
    rollV += (-Math.max(-1, Math.min(1, accel)) * 0.014 - roll) * 60 * dt - rollV * 9 * dt;
    roll += rollV * dt;

    // HUD
    const a = ang(rpm);
    tacho.needle.setAttribute('transform', `rotate(${a.toFixed(2)} ${CX} ${CY})`);
    tacho.sweep.setAttribute('d', arc(0, Math.max(1, rpm), R - 2));
    rpmTxt.textContent = (rpm / 1000).toFixed(1);
    limitFlash -= dt;
    limitTxt.classList.toggle('is-on', limitFlash > 0);
    thrFill.style.transform = `scaleY(${thr.toFixed(3)})`;
    const lit = actions.blinkLit();
    lampL.classList.toggle('is-on', lit && (state.blink === 'left' || state.blink === 'hazard'));
    lampR.classList.toggle('is-on', lit && (state.blink === 'right' || state.blink === 'hazard'));

    const running = state.phase === 'running';
    const powered = running || state.phase === 'cranking';
    return {
      rpm, throttle: thr, running, powered,
      head: powered ? [0, 1, 1][state.headlight] : 0,
      roll: reduced ? 0 : roll,
      shake: reduced || !running ? 0 : 0.0012 * (1 - thr * 0.5),
      smokeRate: running ? 5 + thr * 10 + cold * 9 : 0, // white vapour while it's cold
    };
  }

  return {
    state,
    update,
    setActive(on) {
      active = on;
      ui.hidden = !on;
      if (!on) {
        held = false; heldBy = null; state.want = 0;
        if (state.phase !== 'off') { state.phase = 'off'; state.rpm = 0; }
        sound.engine.set({ rpm: 0 });
        render();
      }
    },
    syncBlink(mode) { state.blink = mode; render(); },
  };
}
