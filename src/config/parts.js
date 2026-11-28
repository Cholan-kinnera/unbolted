// Part map. Object names come from scripts/blender/build_parts.py, which
// groups the raw meshes into PART_<id> objects (run `npm run inspect` on a
// GLB to see what is in it).
//
// Axes (three.js, after glTF export): X = bike length, front of the bike is -X;
// Y = up; Z = width, +Z faces the default camera (the bike's left side).
//
// explode: offset in metres the part travels at full explode.
// delay:   0..1 stagger, where this part starts within the explode phase.
// Specs are for the Unbolted H1, a concept bike; figures are illustrative.

export const BIKE_PARTS = [
  { id: 'frame', label: 'Trellis frame', spec: 'High-tensile steel trellis, tuned to flex for feel', explode: [0, 0, 0], delay: 0 },
  { id: 'front_wheel', label: 'Front wheel', spec: '120/70 ZR17, twin 330 mm discs, radial monobloc calipers', explode: [-0.45, -0.02, 0.6], delay: 0.0, spin: true },
  { id: 'rear_wheel', label: 'Rear wheel', spec: '200/55 ZR17 on a cast five-spoke rim', explode: [0.5, -0.02, 0.6], delay: 0.05, spin: true },
  { id: 'front_fork', label: 'Front fork', spec: '43 mm upside-down fork, fully adjustable', explode: [-0.55, 0.0, 0.3], delay: 0.15 },
  { id: 'front_fairing', label: 'Front fairing', spec: 'Ram-air intake feeds the supercharger at speed', explode: [-0.65, 0.3, 0], delay: 0.2 },
  { id: 'cockpit', label: 'Cockpit', spec: 'Clip-on bars, 6.5" TFT dash, full LED lighting', explode: [-0.35, 0.6, 0.1], delay: 0.25 },
  { id: 'tank', label: 'Fuel tank', spec: '17 litres, sculpted for knee grip', explode: [0, 0.6, 0], delay: 0.3 },
  { id: 'seat', label: 'Seat', spec: 'Single seat, 825 mm high', explode: [0.15, 0.7, 0.1], delay: 0.35 },
  { id: 'tail', label: 'Tail section', spec: 'Tail cowl, subframe cover and LED tail light', explode: [0.6, 0.35, 0], delay: 0.4 },
  { id: 'side_panels', label: 'Side panels', spec: 'Belly pan and side covers', explode: [0, 0.05, 0.55], delay: 0.45 },
  { id: 'swingarm', label: 'Swingarm', spec: 'Single-sided, for quick rear wheel changes', explode: [0.35, -0.2, 0.35], delay: 0.5 },
  { id: 'chain', label: 'Final drive', spec: 'Sealed chain, 530 pitch', explode: [0.2, -0.12, 0.7], delay: 0.55 },
  { id: 'exhaust', label: 'Exhaust', spec: 'Four headers into a single silencer', explode: [0.05, -0.4, 0.35], delay: 0.6 },
  { id: 'engine', label: 'Supercharged engine', spec: '998 cc inline-four, supercharged, 228 hp', explode: [0, -0.2, 0], delay: 0.65 },
];

// Helmet offsets are in the helmet's own units (it is about 0.4 m tall before
// it is scaled up in the scene). +Z is the helmet's face.
export const HELMET_PARTS = [
  { id: 'shell', label: 'Shell', spec: 'Carbon composite shell spreads impact energy', explode: [0, 0, 0], delay: 0 },
  { id: 'peak', label: 'Peak', spec: 'Shades the eyes and deflects roost', explode: [0, 0.1, 0.12], delay: 0.1 },
  { id: 'vents', label: 'Vents', spec: 'Intake and exhaust vents move air across the head', explode: [0, 0.05, 0.16], delay: 0.3 },
  { id: 'padding', label: 'Padding', spec: 'Removable, washable liner and cheek pads', explode: [0, -0.2, -0.04], delay: 0.5 },
];

// Camera "stops" for the detail section: which part to fly to, and the orbit
// (spherical angles in radians, radius in metres) around it.
export const DETAIL_STOPS = [
  { part: 'engine', caption: 'detail-engine', theta: 0.4, phi: 1.32, radius: 2.3 },
  { part: 'front_fork', caption: 'detail-fork', theta: -0.7, phi: 1.3, radius: 2.0 },
  { part: 'rear_wheel', caption: 'detail-wheel', theta: 0.85, phi: 1.32, radius: 2.2 },
];
