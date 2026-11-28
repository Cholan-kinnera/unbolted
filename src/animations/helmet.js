import { state } from './state.js';
import { addCaption } from './captions.js';

// Bike rolls off stage, helmet rises in, then gets its own small teardown.
// `focus` is the helmet's on-stage centre (camera target).
export function addHelmet(tl, at, len, focus) {
  const swap = len * 0.25;
  tl.to(state, { bikeOut: 1, duration: swap, ease: 'power2.in' }, at);
  tl.to(state, { helmetIn: 1, duration: swap, ease: 'power3.out' }, at + swap * 0.55);
  tl.to(state.target, { x: focus.x, y: focus.y, z: focus.z, duration: swap * 1.2, ease: 'power2.inOut' }, at + swap * 0.3);
  tl.to(state.orbit, { theta: 0.7, phi: 1.42, radius: 4.0, duration: swap * 1.2, ease: 'power2.inOut' }, at + swap * 0.3);

  const ex = at + swap * 1.5;
  const exLen = len - (ex - at);
  tl.to(state, { helmetExplode: 1, duration: exLen * 0.55, ease: 'power1.inOut' }, ex);
  tl.to(state, { helmetLabels: 1, duration: exLen * 0.2, ease: 'none' }, ex + exLen * 0.15);
  tl.to(state.orbit, { theta: 0.2, phi: 1.36, radius: 4.4, duration: exLen, ease: 'sine.inOut' }, ex);
  tl.to(state, { helmetSpin: -Math.PI * 0.18, duration: exLen, ease: 'none' }, ex);

  addCaption(tl, 'helmet', at + swap * 1.1, exLen * 0.5);
}
