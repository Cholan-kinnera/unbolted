import gsap from 'gsap';

// Progress bar: eases toward the real progress so small files don't make it jump.
export function createPreloader() {
  const root = document.getElementById('preloader');
  const fill = document.getElementById('pl-fill');
  const pct = document.getElementById('pl-pct');
  const shown = { p: 0 };
  document.body.classList.add('loading');

  const render = () => {
    fill.style.transform = `scaleX(${shown.p})`;
    pct.textContent = Math.round(shown.p * 100);
  };

  return {
    set(p) {
      gsap.to(shown, { p, duration: 0.4, ease: 'power2.out', overwrite: true, onUpdate: render });
    },
    // Finishes the bar, then wipes the loader away. Resolves when it is gone.
    done() {
      return new Promise((resolve) => {
        gsap
          .timeline({ onComplete: () => { root.remove(); document.body.classList.remove('loading'); resolve(); } })
          .to(shown, { p: 1, duration: 0.35, ease: 'power2.out', onUpdate: render })
          .to('.pl-inner', { autoAlpha: 0, y: -12, duration: 0.4, ease: 'power2.in' })
          .to(root, { clipPath: 'inset(0 0 100% 0)', duration: 0.9, ease: 'expo.inOut' }, '-=0.1');
      });
    },
    fail(err) {
      pct.parentElement.textContent = 'Could not load the 3D model. Please refresh.';
      console.error(err);
    },
  };
}
