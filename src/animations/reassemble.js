import { state } from './state.js';
import { addCaption } from './captions.js';

// Parts fly home and the camera pulls back to a wide 3/4 view.
// `center` is the assembled bike's centre (the camera target).
export function addReassemble(tl, at, len, center) {
  tl.to(state, { explode: 0, duration: len * 0.8, ease: 'power2.inOut' }, at);
  tl.to(state.target, { x: center.x, y: center.y, z: center.z, duration: len * 0.8, ease: 'power2.inOut' }, at);
  tl.to(state.orbit, { theta: 0.55, phi: 1.38, radius: 4.6, duration: len, ease: 'power2.inOut' }, at);
  addCaption(tl, 'reassemble', at + len * 0.35, len * 0.3);
}
