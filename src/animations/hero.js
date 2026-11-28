import gsap from 'gsap';
import { state } from './state.js';
import { cap } from './captions.js';

// Time-based intro after the preloader: the bike rotates in on its own
// "intro" group (separate from the scroll and parallax groups, so the three
// never fight over the same transform).
export function playIntro(introGroup) {
  const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
  tl.from(introGroup.rotation, { y: -1.4, duration: 3.2 }, 0)
    .from(introGroup.position, { y: 0.25, duration: 2.6 }, 0)
    // clip-path + y only: opacity and scale of #bigword belong to the scroll timeline
    .from('#bigword', { clipPath: 'inset(100% 0% 0% 0%)', yPercent: 6, duration: 2.4 }, 0.1)
    .from(`${cap('hero')} > *`, { autoAlpha: 0, y: 40, duration: 1.4, stagger: 0.09 }, 0.5)
    .from('.nav', { autoAlpha: 0, y: -16, duration: 1.2 }, 0.9);
  return tl;
}

// Scroll part of the hero: the camera swings from the 3/4 front view to the
// side view the teardown starts from, and the hero type clears out.
export function addHero(tl, at, len) {
  tl.to(state.orbit, { theta: 0.15, phi: 1.42, radius: 4.9, duration: len, ease: 'power1.inOut' }, at);
  tl.to(state, { heroIdle: 0, duration: len * 0.6, ease: 'none' }, at);
  tl.to(cap('hero'), { autoAlpha: 0, y: -40, duration: len * 0.45, ease: 'power2.in' }, at + 0.05);
  tl.to('#bigword', { autoAlpha: 0, scale: 0.92, duration: len * 0.8, ease: 'power1.in' }, at);
}
