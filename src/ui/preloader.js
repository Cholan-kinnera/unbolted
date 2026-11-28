import gsap from 'gsap';

// Progress bar: eases toward the real progress so small files don't make it jump.
export function createPreloader() {
  const root = document.getElementById('preloader');
  const fill = document.getElementById('pl-fill');
  const pct = document.getElementById('pl-pct');
  const shown = { p: 0 };
  document.body.classList.add('loading');

  // the title is set in the web serif: show it once that font is in, so it
  // doesn't jump from the fallback face (give up waiting after 1.5 s)
  const mark = root.querySelector('.pl-mark');
  if (mark && document.fonts) {
    mark.style.opacity = 0;
    Promise.race([
      document.fonts.load('42px "Instrument Serif"'),
      new Promise((r) => setTimeout(r, 1500)),
    ]).then(() => gsap.to(mark, { opacity: 1, duration: 0.5 }));
  }

  const render = () => {
    fill.style.transform = `scaleX(${shown.p})`;
    pct.textContent = Math.round(shown.p * 100);
  };

  return {
    set(p) {
      gsap.to(shown, { p, duration: 0.4, ease: 'power2.out', overwrite: true, onUpdate: render });
    },
    // Finishes the bar, waits for the web fonts (so no text re-flows after
    // the reveal), then fades the loader out. onReveal fires as the fade
    // starts, so the intro plays through it instead of after a blank frame.
    // Resolves when the loader is gone.
    async done({ onReveal } = {}) {
      await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 2500))]);
      return new Promise((resolve) => {
        gsap
          .timeline({ onComplete: () => { root.remove(); document.body.classList.remove('loading'); resolve(); } })
          .to(shown, { p: 1, duration: 0.35, ease: 'power2.out', onUpdate: render })
          .to('.pl-inner', { autoAlpha: 0, y: -10, duration: 0.45, ease: 'power2.in' })
          .call(() => onReveal?.())
          .to(root, { autoAlpha: 0, duration: 0.8, ease: 'power2.inOut' }, '<0.2');
      });
    },
    fail(err) {
      pct.parentElement.textContent = 'Could not load the 3D model. Please refresh.';
      console.error(err);
    },
  };
}
