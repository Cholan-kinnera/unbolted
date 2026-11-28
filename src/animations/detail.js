import { state } from './state.js';
import { addCaption } from './captions.js';

// Camera fly-through of a few parts while the bike is still exploded.
// `stops` carry a precomputed world position (the part's exploded position),
// so the timeline can target plain numbers.
export function addDetail(tl, at, len, stops) {
  const step = len / stops.length;
  tl.to(state, { bikeLabels: 0, duration: step * 0.3, ease: 'none' }, at);

  stops.forEach((s, i) => {
    const t = at + i * step;
    const move = step * 0.45; // travel to the stop, then linger
    tl.to(state.target, { x: s.pos.x, y: s.pos.y, z: s.pos.z, duration: move, ease: 'power2.inOut' }, t);
    tl.to(state.orbit, { theta: s.theta, phi: s.phi, radius: s.radius, duration: move, ease: 'power2.inOut' }, t);
    // a slow drift while lingering keeps the shot alive
    tl.to(state.orbit, { theta: s.theta + 0.18, duration: step - move, ease: 'none' }, t + move);
    addCaption(tl, s.caption, t + move * 0.6, step * 0.35, { fade: step * 0.18 });
  });
}
