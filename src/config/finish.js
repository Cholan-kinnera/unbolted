import * as THREE from 'three';

// Paint and material setup for the bike, shared by the scroll page and the
// showroom. The same values drive the Blender product renders
// (scripts/blender/render_cards.py: EDITIONS, MATERIAL_FIXES), so the photos
// and the live 3D model match. Colours are linear RGB, as in Blender.

export const BODY_MAT = 'Vt_Liu.001';
export const FRAME_MAT = 'Vt_Liu.006';

// body: upper paint; lower: the colour the paint fades into below the
// pinstripe; stripe: the pinstripe (all linear RGB).
export const EDITIONS = [
  { id: 'black', name: 'Carbon Black', tag: 'The original', body: [0.015, 0.015, 0.017], lower: [0.06, 0.062, 0.066], stripe: [0.02, 0.62, 0.18], metal: 0.9, frame: [0.0, 0.35, 0.01], swatch: '#101113', accent: '#37e27d', price: 31900 },
  { id: 'red', name: 'Ignition Red', tag: 'Loud by design', body: [0.42, 0.012, 0.018], lower: [0.012, 0.012, 0.014], stripe: [0.8, 0.8, 0.82], metal: 0.7, frame: [0.02, 0.02, 0.02], swatch: '#b3141c', accent: '#ff4a3d', price: 32400 },
  { id: 'pearl', name: 'Arctic Pearl', tag: 'Cold and clean', body: [0.78, 0.79, 0.8], lower: [0.05, 0.052, 0.056], stripe: [0.02, 0.62, 0.18], metal: 0.3, frame: [0.0, 0.35, 0.01], swatch: '#e6e7ea', accent: '#37e27d', price: 32400 },
  { id: 'blue', name: 'Midnight Gold', tag: 'Limited run', body: [0.006, 0.018, 0.07], lower: [0.004, 0.005, 0.012], stripe: [0.65, 0.42, 0.08], metal: 0.85, frame: [0.55, 0.38, 0.08], swatch: '#14244a', accent: '#d9a441', price: 33900 },
];

export const formatPrice = (n) => '$' + n.toLocaleString('en-US');

// The source model marks tyres and black plastics as perfect mirrors
// (metallic 1, roughness 0). name: [metalness, roughness, clearcoat]
const FIXES = {
  // body paint: metalness comes from the edition (applyEdition). A full clear
  // coat reflects three's bright RoomEnvironment at grazing angles and turns
  // dark paint grey, so the web model uses only a light one.
  'Vt_Liu.001': [0.9, 0.22, 0.25],
  'Vt_Liu.005': [0.0, 0.82, 0.0], // tyres (the source marks them 95% metallic)
  'Vt_Liu.016': [0.0, 0.62, 0.0], // rims, rubber and black hardware
  'Vt_Liu.011': [0.25, 0.4, 0.0], // black castings
  'Vt_Liu.004': [0.4, 0.18, 0.0], // rims: gloss black
  'Vt_Liu.003': [0.3, 0.3, 0.0],
  'Vt_Liu.015': [1.0, 0.18, 0.0], // silver trim
  'Vt_Liu.006': [0.6, 0.35, 0.6], // frame paint
};

// Unbolted decals (UB_* materials from build_parts.py) sit a hair above the
// paint: draw them over it instead of fighting it for depth. Call on the
// bike and the helmet.
export function fixDecals(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m.name.startsWith('UB_')) continue;
      m.transparent = true;
      m.depthWrite = false;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -2;
      m.polygonOffsetUnits = -2;
    }
  });
}

// ---- livery: two-tone paint with a fade and a pinstripe ------------------
// The split line is a plane through the assembled bike, rising towards the
// tail: v = dot(LIVERY_PLANE.xyz, p) + LIVERY_PLANE.w, in model units
// (metres). v is baked per vertex at load (the "livery" attribute), so the
// paint stays put when the parts explode. Mirrored in render_cards.py.
export const LIVERY_PLANE = [-0.1, 1.0, 0.0, -0.6];

function bakeLivery(root) {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4();
  const rootInv = root.matrixWorld.clone().invert();
  const p = new THREE.Vector3();
  const [a, b, c, d] = LIVERY_PLANE;
  root.traverse((o) => {
    if (!o.isMesh || ![].concat(o.material).some((m) => m.name === BODY_MAT)) return;
    toRoot.multiplyMatrices(rootInv, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    const v = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(toRoot);
      v[i] = a * p.x + b * p.y + c * p.z + d;
    }
    o.geometry.setAttribute('livery', new THREE.BufferAttribute(v, 1));
  });
}

// Adds the livery to a body paint material (once; safe after clones).
function liveryUniforms(m) {
  // (material.clone() deep-copies userData as JSON, so check it is still live)
  if (m.userData.livery?.uLower?.value?.isColor) return m.userData.livery;
  const u = (m.userData.livery = { uLower: { value: new THREE.Color() }, uStripe: { value: new THREE.Color() } });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float livery;\nvarying float vLivery;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLivery = livery;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLower;\nuniform vec3 uStripe;\nvarying float vLivery;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float v = vLivery, aa = fwidth(v) * 1.2;
          // upper paint fades into the lower colour over ~14 cm below the line
          diffuseColor.rgb = mix(uLower, diffuseColor.rgb, smoothstep(-0.14, -0.004, v));
          // a main pinstripe on the split and a hairline 12 mm below it
          float s1 = 1.0 - smoothstep(0.0022 - aa, 0.0022 + aa, abs(v));
          float s2 = 1.0 - smoothstep(0.0009 - aa, 0.0009 + aa, abs(v + 0.012));
          diffuseColor.rgb = mix(diffuseColor.rgb, uStripe, max(s1, s2 * 0.85));
        }`
      );
  };
  m.customProgramCacheKey = () => 'unbolted-livery';
  m.needsUpdate = true;
  return u;
}

// ---- lights ---------------------------------------------------------------
// The lamp materials come from build_parts.py (UB_HeadLED, UB_TailLED,
// UB_Blinker*). Blinkers are off until setBlinkers turns them on.
const BLINKERS = ['UB_BlinkerFront', 'UB_BlinkerRear'];
const BLINK_ON = 1.6; // x emissive (1, 0.22, 0) unclamped = amber, not yellow

export function setupLights(root) {
  const lamps = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (m.name === 'UB_TailLED' || m.name === 'UB_TailLens' || m.name === 'UB_PlateLight') {
        m.toneMapped = false; // let the LEDs read as light, not grey paint
        m.userData.baseEmissive = m.emissive.clone();
      }
      if (m.name === 'UB_Windscreen' || m.name === 'UB_HeadLens') {
        m.depthWrite = false;
        m.envMapIntensity = 1.6;
      }
      if (BLINKERS.includes(m.name)) {
        m.emissive.setRGB(1.0, 0.22, 0.0, THREE.LinearSRGBColorSpace);
        m.emissiveIntensity = 0;
        lamps.push(m);
      }
    }
  });
  return lamps;
}

// Each blinker material covers a left and right lamp in one mesh (front
// pair, rear pair), so the side is chosen in the shader: emissive is masked
// by which side of the bike (root-space Z, + = left) the fragment is on.
// Call once on the loaded bike, after buildParts() and before the first
// render, so the shader compiles once with the mask in it.
export function prepareBlinkers(root) {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4();
  const rootInv = root.matrixWorld.clone().invert();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!BLINKERS.includes(m.name) || m.userData.side) continue;
      toRoot.multiplyMatrices(rootInv, o.matrixWorld);
      const u = { uBlinkL: { value: 1 }, uBlinkR: { value: 1 }, uToRoot: { value: toRoot.clone() } };
      m.userData.side = u;
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, u);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform mat4 uToRoot;\nvarying float vSideZ;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSideZ = (uToRoot * vec4(position, 1.0)).z;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uBlinkL;\nuniform float uBlinkR;\nvarying float vSideZ;')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(uBlinkR, uBlinkL, step(0.0, vSideZ));');
      };
      m.customProgramCacheKey = () => 'ub-blinker-side';
      m.needsUpdate = true;
    }
  });
}

// Blink 'left', 'right' or 'hazard' (both), or stop ('off'). `true` and
// `false` still mean hazard and off. The relay runs at ~1.5 Hz.
export function setBlinkers(root, mode) {
  if (mode === true) mode = 'hazard';
  if (!mode) mode = 'off';
  const mats = [];
  root.traverse((o) => {
    if (o.isMesh) for (const m of [].concat(o.material)) if (BLINKERS.includes(m.name)) mats.push(m);
  });
  clearInterval(root.userData.blinkTimer);
  const L = mode === 'left' || mode === 'hazard' ? 1 : 0;
  const R = mode === 'right' || mode === 'hazard' ? 1 : 0;
  const side = mode === 'hazard' ? 'both' : mode;
  for (const m of mats) if (m.userData.side) { m.userData.side.uBlinkL.value = L; m.userData.side.uBlinkR.value = R; }
  let lit = false;
  const set = (v) => {
    mats.forEach((m) => { m.emissiveIntensity = v; m.toneMapped = !v; });
    root.userData.onBlink?.(v > 0, side);
  };
  set(0);
  if (mode !== 'off') {
    root.userData.blinkTimer = setInterval(() => set((lit = !lit) ? BLINK_ON : 0), 340);
    set(BLINK_ON); lit = true;
  }
}

// Call once on the loaded bike, before buildParts() clones the materials.
export function fixBikeMaterials(root) {
  fixDecals(root);
  bakeLivery(root);
  setupLights(root);
  const swapped = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const fix = (m) => {
      const f = FIXES[m.name];
      if (!f) return m;
      if (swapped.has(m)) return swapped.get(m);
      let out = m;
      if (f[2] > 0) {
        // clear coat needs the physical material
        out = new THREE.MeshPhysicalMaterial({
          name: m.name,
          color: m.color,
          clearcoat: f[2],
          clearcoatRoughness: 0.04,
          side: m.side,
        });
      }
      out.metalness = f[0];
      out.roughness = f[1];
      if (m.name === 'Vt_Liu.015') out.color.setRGB(0.62, 0.63, 0.65, THREE.LinearSRGBColorSpace);
      if (m.name === 'Vt_Liu.005') {
        // tyre rubber: near-black, and only a faint sheen from the studio
        out.color.setRGB(0.018, 0.018, 0.02, THREE.LinearSRGBColorSpace);
        out.envMapIntensity = 0.45;
      }
      swapped.set(m, out);
      return out;
    };
    o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
  });
}

// Repaints body and frame. Works after buildParts (it matches by name).
export function applyEdition(root, edition, { animate = null } = {}) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      const rgb = m.name === BODY_MAT ? edition.body : m.name === FRAME_MAT ? edition.frame : null;
      if (!rgb) continue;
      const target = new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.LinearSRGBColorSpace);
      if (animate) animate(m.color, target);
      else m.color.copy(target);
      if (m.name === BODY_MAT) {
        if (animate) animate(m, { metalness: edition.metal });
        else m.metalness = edition.metal;
        const u = liveryUniforms(m);
        const lower = new THREE.Color().setRGB(...edition.lower, THREE.LinearSRGBColorSpace);
        const stripe = new THREE.Color().setRGB(...edition.stripe, THREE.LinearSRGBColorSpace);
        if (animate) { animate(u.uLower.value, lower); animate(u.uStripe.value, stripe); }
        else { u.uLower.value.copy(lower); u.uStripe.value.copy(stripe); }
      }
    }
  });
}
