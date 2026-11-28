import gsap from 'gsap';
import { state } from './state.js';
import { cap } from './captions.js';

// Time-based intro after the preloader: the bike rotates in on its own
// "intro" group (separate from the scroll and parallax groups, so the three
// never fight over the same transform).
// Built paused while the preloader is still up: the from() states apply at
// once, so nothing flashes in its final place before the intro plays.
export function createIntro(introGroup) {
  const tl = gsap.timeline({ paused: true, defaults: { ease: 'expo.out' } });
  // cinematic open: letterbox bars hold, then retract as the bike settles
  tl.to('.letterbox i:first-child', { yPercent: -100, duration: 1.8, ease: 'expo.inOut' }, 1.3)
    .to('.letterbox i:last-child', { yPercent: 100, duration: 1.8, ease: 'expo.inOut' }, 1.3)
    .set('.letterbox', { display: 'none' });
  tl.from(introGroup.rotation, { y: -1.4, duration: 3.2 }, 0)
    .from(introGroup.position, { y: 0.25, duration: 2.6 }, 0)
    // clip-path + y only: opacity and scale of #bigword belong to the scroll timeline
    .from('#webgl', { autoAlpha: 0, duration: 1.4, ease: 'power2.out' }, 0)
    .from('#bigword', { clipPath: 'inset(100% 0% 0% 0%)', yPercent: 6, duration: 2.4 }, 0.2)
    .from(`${cap('hero')} > *`, { autoAlpha: 0, y: 40, duration: 1.4, stagger: 0.09 }, 0.7)
    .from(`${cap('hero-stats')} > li`, { autoAlpha: 0, y: 30, duration: 1.2, stagger: 0.1 }, 1.4)
    .from('.nav', { autoAlpha: 0, y: -16, duration: 1.2 }, 1.1);
  return tl;
}

// Scroll part of the hero: the camera swings from the 3/4 front view to the
// side view the teardown starts from, and the hero type clears out.
export function addHero(tl, at, len) {
  tl.to(state.orbit, { theta: 0.15, phi: 1.42, radius: 4.9, duration: len, ease: 'power1.inOut' }, at);
  tl.to(state, { heroIdle: 0, duration: len * 0.6, ease: 'none' }, at);
  tl.to(cap('hero'), { autoAlpha: 0, y: -40, duration: len * 0.45, ease: 'power2.in' }, at + 0.05);
  tl.to(cap('hero-stats'), { autoAlpha: 0, y: -30, duration: len * 0.4, ease: 'power2.in' }, at);
  tl.to('#bigword', { autoAlpha: 0, scale: 0.92, duration: len * 0.8, ease: 'power1.in' }, at);
}
