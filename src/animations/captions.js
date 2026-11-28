// Caption helpers shared by the section builders. Captions live in a fixed
// overlay and are faded in and out by the master scroll timeline, so a caption
// is always in sync with the 3D scene behind it.
export const cap = (name) => `[data-cap="${name}"]`;

// Adds a caption that fades and rises in at `at`, holds, then fades out.
// All times are in timeline units (1 unit = 1 viewport height of scroll).
export function addCaption(tl, name, at, hold, { fade = 0.35 } = {}) {
  tl.fromTo(
    cap(name),
    { autoAlpha: 0, y: 40 },
    { autoAlpha: 1, y: 0, duration: fade, ease: 'power2.out' },
    at
  );
  tl.to(cap(name), { autoAlpha: 0, y: -30, duration: fade, ease: 'power2.in' }, at + fade + hold);
}
