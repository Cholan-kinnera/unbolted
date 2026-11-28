import gsap from 'gsap';

// Cursor parallax: the whole stage leans slightly toward the mouse.
// gsap.quickTo reuses one tween per property, so it is cheap to call on
// every pointermove and gives a smooth eased follow.
export function setupParallax(group, { strength = 0.08 } = {}) {
  if (window.matchMedia('(pointer: coarse)').matches) return;
  const toY = gsap.quickTo(group.rotation, 'y', { duration: 1.4, ease: 'power3.out' });
  const toX = gsap.quickTo(group.rotation, 'x', { duration: 1.4, ease: 'power3.out' });
  window.addEventListener('pointermove', (e) => {
    const nx = e.clientX / window.innerWidth - 0.5;
    const ny = e.clientY / window.innerHeight - 0.5;
    toY(nx * strength * 2);
    toX(ny * strength);
  });
}
