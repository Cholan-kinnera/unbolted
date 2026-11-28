import { state } from './state.js';
import { addCaption } from './captions.js';

// The teardown. Parts separate (staggering is done per part in
// applyExplode, driven by this one number) while the camera makes a slow orbit:
// out to the rear 3/4, then round toward the front.
export function addExplode(tl, at, len) {
  const sep = len * 0.72; // time spent separating; the rest is a held orbit

  tl.to(state, { explode: 1, duration: sep, ease: 'power1.inOut' }, at);
  // Wheels spin with scroll: proportional to the explode progress.
  tl.to(state, { wheelSpin: Math.PI * 8, duration: len, ease: 'none' }, at);
  tl.to(state, { bikeLabels: 1, duration: len * 0.15, ease: 'none' }, at + len * 0.12);

  // Two-leg orbit. Radius grows as the parts spread so everything stays in frame.
  tl.to(state.orbit, { theta: 0.75, phi: 1.24, radius: 6.1, duration: sep, ease: 'sine.inOut' }, at);
  tl.to(state.target, { y: 0.7, duration: sep, ease: 'sine.inOut' }, at);
  tl.to(state.orbit, { theta: -0.35, phi: 1.32, duration: len - sep, ease: 'sine.inOut' }, at + sep);

  addCaption(tl, 'explode-intro', at + 0.1, len * 0.4);
}
