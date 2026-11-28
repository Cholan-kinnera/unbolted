import { gsap } from 'gsap';

// A quiet custom cursor: a dot that tracks the pointer exactly and a thin ring
// that follows it with a soft lag. The ring opens up over anything you can
// click (links, buttons, 3D parts) and tightens while the button is down.
// Only for mouse/trackpad users; touch screens and text fields keep the
// system cursor.
const INTERACTIVE = 'a, button, [role="radio"], [role="tab"], label, select, summary, .hotspot';
const TEXT = 'input, textarea, [contenteditable="true"]';

export function initCursor() {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const dot = document.createElement('div');
  const ring = document.createElement('div');
  dot.className = 'cursor-dot';
  ring.className = 'cursor-ring';
  dot.setAttribute('aria-hidden', 'true');
  ring.setAttribute('aria-hidden', 'true');
  document.body.append(ring, dot);
  document.documentElement.classList.add('has-cursor');

  const lag = reduced ? 0.01 : 0.38;
  const dotX = gsap.quickTo(dot, 'x', { duration: 0.08, ease: 'power3.out' });
  const dotY = gsap.quickTo(dot, 'y', { duration: 0.08, ease: 'power3.out' });
  const ringX = gsap.quickTo(ring, 'x', { duration: lag, ease: 'power3.out' });
  const ringY = gsap.quickTo(ring, 'y', { duration: lag, ease: 'power3.out' });

  let shown = false;
  let state = '';
  const setState = (s) => {
    if (s === state) return;
    state = s;
    ring.dataset.state = s;
    dot.dataset.state = s;
  };

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (!shown) {
      // first move: jump into place instead of flying in from the corner
      gsap.set([dot, ring], { x: e.clientX, y: e.clientY });
      document.documentElement.classList.add('cursor-in');
      shown = true;
    }
    dotX(e.clientX); dotY(e.clientY);
    ringX(e.clientX); ringY(e.clientY);
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest(TEXT)) setState('text');
    else if (t?.closest(INTERACTIVE) || (t?.tagName === 'CANVAS' && t.style.cursor === 'pointer')) setState('hover');
    else if (t?.tagName === 'CANVAS' && document.body.classList.contains('sr')) setState('drag');
    else setState('');
  }, { passive: true });

  addEventListener('pointerdown', () => ring.classList.add('is-down'));
  addEventListener('pointerup', () => ring.classList.remove('is-down'));
  document.documentElement.addEventListener('pointerleave', () => {
    document.documentElement.classList.remove('cursor-in');
    shown = false;
  });
}
