// The single source of truth the render loop reads every frame.
// The scroll timeline only tweens these plain numbers; nothing in the
// timeline touches three.js objects directly. That keeps scrubbing backwards
// and forwards deterministic: every frame is a pure function of scroll.
export const state = {
  // Camera orbits `target` on a sphere: theta = around Y (0 = camera on +Z,
  // looking at the bike's left side; negative = toward the front), phi = from
  // straight up (PI/2 = level), radius in metres.
  orbit: { theta: -0.6, phi: 1.36, radius: 4.4 },
  target: { x: 0, y: 0.5, z: 0 },

  explode: 0, // 0 assembled .. 1 fully exploded (staggered per part)
  wheelSpin: 0, // radians added to both wheels
  bikeLabels: 0, // 0..1 label visibility
  bikeOut: 0, // 0 bike on stage .. 1 bike driven off for the helmet

  helmetIn: 0, // 0 hidden .. 1 on stage
  helmetExplode: 0,
  helmetLabels: 0,
  helmetSpin: 0,

  heroIdle: 1, // strength of the hero's idle drift, fades out as you scroll
};
