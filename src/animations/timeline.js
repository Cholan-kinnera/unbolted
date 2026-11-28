import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { addHero } from './hero.js';
import { addExplode } from './explode.js';
import { addDetail } from './detail.js';
import { addReassemble } from './reassemble.js';
import { addHelmet } from './helmet.js';

gsap.registerPlugin(ScrollTrigger);

// Section lengths in "units": 1 unit = one viewport height of scrolling.
// The scroll spacers in index.html get exactly these heights, and the master
// timeline uses the same numbers as its time axis, so timeline time ==
// scrollY / innerHeight. That makes placing a beat at "1.5 screens into the
// explode" literal, and keeps the canvas fixed instead of pinning sections.
const DESKTOP = { hero: 1.2, explode: 4.5, detail: 3.6, reassemble: 2, helmet: 4.5 };
const MOBILE = { hero: 1, explode: 3.2, detail: 1.4, reassemble: 1.4, helmet: 3.2 };

export function buildTimeline({ mobile, detailStops, bikeCenter, helmetFocus }) {
  const L = mobile ? MOBILE : DESKTOP;
  // Mobile gets a lighter timeline: only the engine stop in the fly-through.
  const stops = mobile ? detailStops.slice(0, 1) : detailStops;

  for (const el of document.querySelectorAll('[data-section]')) {
    el.style.height = `${L[el.dataset.section] * 100}svh`;
  }

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: '#scroll',
      start: 'top top',
      end: 'bottom top',
      // scrub: a number adds catch-up smoothing on top of Lenis; 1 s feels
      // weighty without lag.
      scrub: mobile ? 0.6 : 1,
      invalidateOnRefresh: true,
    },
  });

  let t = 0;
  addHero(tl, t, L.hero);
  t += L.hero;
  addExplode(tl, t, L.explode);
  t += L.explode;
  addDetail(tl, t, L.detail, stops);
  t += L.detail;
  addReassemble(tl, t, L.reassemble, bikeCenter);
  t += L.reassemble;
  addHelmet(tl, t, L.helmet, helmetFocus);
  t += L.helmet;

  // Pad so the timeline's total duration equals the scroll length exactly
  // (otherwise GSAP would stretch it to fit and the 1 unit = 1 screen rule breaks).
  tl.set({}, {}, t);
  return { tl, sections: L, total: t };
}
