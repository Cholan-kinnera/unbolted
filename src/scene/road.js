import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Road mode scenery: a quiet city street in the evening, the bike parked at
// the kerb under a street lamp. Everything is generated in code (no
// textures or models to download).
//
//   - fresh asphalt with crisp markings, drawn on a canvas, and a roughness
//     map so the lamp catches a soft sheen on the surface
//   - kerbs and paving-slab pavements on both sides, a low wall behind each
//   - rows of buildings with lit windows (one merged mesh, one draw call)
//   - the street lamp over the bike: a real shadow-casting spot light, a
//     glowing lamp head and a faint shaft of light
//   - more lamps down the street: glowing heads and pools of light, no real
//     lights, so they cost almost nothing
//   - a night sky with a faint city glow on the horizon, and fog
//
// Axes as the bike: front is -X, +Z is the bike's left side (the default
// camera side). The bike sits at the origin, parked by the near kerb.

const KERB = -0.85; // the near kerb's face, behind the bike
const ROAD_W = 8; // two 4 m lanes
const FAR_KERB = KERB + ROAD_W;
const WALK = 3.75; // pavement width
const CURB_H = 0.14;
const LEN = 240; // street length along X

// a small seeded random, so the street looks the same on every visit
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function canvasTex(w, h, draw, renderer, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

function grain(g, w, h, amount, rand) {
  const img = g.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

// 8 m of road along U, the full 8 m width across V
function asphalt(renderer) {
  const rand = rng(7);
  const map = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#2a2b2e';
    g.fillRect(0, 0, w, h);
    grain(g, w, h, 26, rand);
    // markings: an edge line by each kerb, a dashed centre line (3 m / 5 m)
    g.fillStyle = 'rgba(178,176,168,0.8)'; // paint, not light: kept below the bloom threshold
    const px = h / ROAD_W;
    g.fillRect(0, 0.3 * px, w, 0.12 * px);
    g.fillRect(0, h - 0.42 * px, w, 0.12 * px);
    g.fillRect(0, h / 2 - 0.06 * px, w * (3 / 8), 0.12 * px);
  }, renderer);
  // smoother, shinier patches where tyres have polished the surface
  const rough = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#d0d0d0';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = rand() * w, y = rand() * h, r = 8 + rand() * 30;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const v = Math.round(110 + rand() * 80);
      gr.addColorStop(0, `rgba(${v},${v},${v},0.7)`);
      gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    grain(g, w, h, 30, rand);
  }, renderer, false);
  return { map, rough };
}

// concrete paving slabs, 0.6 m square: 2.4 m per texture repeat
function paving(renderer) {
  const rand = rng(11);
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#5d5c59';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const v = Math.round((rand() - 0.5) * 14);
      g.fillStyle = `rgba(${128 + v},${128 + v},${126 + v},0.08)`;
      g.fillRect(i * 128, j * 128, 128, 128);
    }
    grain(g, w, h, 22, rand);
    g.fillStyle = 'rgba(20,20,20,0.55)';
    for (let i = 0; i <= 4; i++) { g.fillRect(i * 128 - 1, 0, 2, h); g.fillRect(0, i * 128 - 1, w, 2); }
  }, renderer);
}

// windows: 16 × 16 tiles, one window per tile (2 m wide, 3.2 m a floor)
function windows(renderer) {
  const rand = rng(23);
  return canvasTex(512, 512, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      const r = rand();
      if (r > 0.3) continue;
      g.fillStyle = r < 0.16 ? '#ffc77e' : r < 0.24 ? '#cfe0ff' : '#7a6448';
      g.globalAlpha = 0.55 + rand() * 0.45;
      g.fillRect(i * 32 + 9, j * 32 + 10, 14, 14);
    }
    g.globalAlpha = 1;
  }, renderer);
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function skyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        p.z = p.w * 0.99999; // always just inside the far plane
        gl_Position = p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying vec3 vDir;
      void main() {
        float h = normalize(vDir).y;
        // evening: deep blue overhead, a warm haze of city light at the horizon
        vec3 glow = vec3(0.32, 0.2, 0.16), low = vec3(0.1, 0.12, 0.22), zen = vec3(0.02, 0.03, 0.08);
        vec3 col = mix(glow, low, smoothstep(0.0, 0.12, h));
        col = mix(col, zen, smoothstep(0.1, 0.6, h));
        col *= mix(1.0, 0.35, uNight);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

// a street lamp: pole, arm reaching over the road, lamp head. `dir` is +1
// when the arm reaches towards +Z (the near-side lamps), -1 on the far side.
const POLE_H = 4.9;
const ARM = 1.3;
function lampParts(dir) {
  const pole = new THREE.CylinderGeometry(0.055, 0.085, POLE_H, 12);
  pole.translate(0, POLE_H / 2, 0);
  const arm = new THREE.CylinderGeometry(0.035, 0.035, ARM + 0.1, 8);
  arm.rotateX(Math.PI / 2);
  arm.translate(0, POLE_H - 0.12, (dir * ARM) / 2);
  const base = new THREE.CylinderGeometry(0.13, 0.15, 0.5, 12);
  base.translate(0, 0.25, 0);
  const head = new THREE.BoxGeometry(0.34, 0.1, 0.62);
  head.translate(0, POLE_H - 0.14, dir * ARM);
  for (const g of [pole, arm, base, head]) g.deleteAttribute('uv');
  return {
    metal: mergeGeometries([pole, arm, base, head]),
    lens: new THREE.PlaneGeometry(0.28, 0.52).rotateX(Math.PI / 2).translate(0, POLE_H - 0.195, dir * ARM),
  };
}

export function createRoad(renderer, { mobile = false } = {}) {
  const group = new THREE.Group();
  group.visible = false;
  const rand = rng(5);

  // ---- ground under everything, then the road ----
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  group.add(ground);

  const { map, rough } = asphalt(renderer);
  map.repeat.set(LEN / 8, 1);
  rough.repeat.set(LEN / 6, 1.5);
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(LEN, ROAD_W),
    new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 0.95, metalness: 0, envMapIntensity: 0.08 })
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0, KERB + ROAD_W / 2);
  road.receiveShadow = true;
  group.add(road);

  // ---- kerbs, pavements and the low walls behind them ----
  const slab = paving(renderer);
  slab.repeat.set(LEN / 2.4, WALK / 2.4);
  const walkMat = new THREE.MeshStandardMaterial({ map: slab, roughness: 0.9, envMapIntensity: 0.06 });
  const kerbMat = new THREE.MeshStandardMaterial({ color: 0x8a8984, roughness: 0.8, envMapIntensity: 0.08 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x24252a, roughness: 0.95, envMapIntensity: 0.05 });
  for (const side of [-1, 1]) {
    const edge = side < 0 ? KERB : FAR_KERB; // the kerb face
    const kerb = new THREE.Mesh(new THREE.BoxGeometry(LEN, CURB_H + 0.02, 0.16), kerbMat);
    kerb.position.set(0, (CURB_H + 0.02) / 2 - 0.02, edge + side * 0.08);
    kerb.receiveShadow = true;
    const walk = new THREE.Mesh(new THREE.PlaneGeometry(LEN, WALK), walkMat);
    walk.rotation.x = -Math.PI / 2;
    walk.position.set(0, CURB_H - 0.005, edge + side * (0.16 + WALK / 2));
    walk.receiveShadow = true;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(LEN, 0.85, 0.3), wallMat);
    wall.position.set(0, 0.42, edge + side * (0.16 + WALK + 0.15));
    group.add(kerb, walk, wall);
  }

  // ---- buildings: one merged mesh, windows from one emissive texture ----
  const boxes = [];
  for (const side of [-1, 1]) {
    const front = side < 0 ? KERB - 11 : FAR_KERB + 11;
    for (let x = -LEN / 2; x < LEN / 2;) {
      const w = 8 + rand() * 14, d = 9 + rand() * 8, h = 10 + rand() * 30;
      const setback = rand() * 3;
      const b = new THREE.BoxGeometry(w, h, d);
      // windows in world units: one 2 m × 3.2 m tile per window, offset per
      // building so neighbours don't share a pattern
      const uv = b.attributes.uv;
      const ou = Math.floor(rand() * 16) / 16, ov = Math.floor(rand() * 16) / 16;
      for (let f = 0; f < 6; f++) {
        const fw = f < 2 ? d : w;
        for (let k = 0; k < 4; k++) {
          const i = f * 4 + k;
          if (f === 2 || f === 3) uv.setXY(i, 0.002, 0.002); // roof and floor: dark
          else uv.setXY(i, uv.getX(i) * (fw / 2) / 16 + ou, uv.getY(i) * (h / 3.2) / 16 + ov);
        }
      }
      b.translate(x + w / 2, h / 2 - 0.02, front + side * (d / 2 + setback));
      const tone = 0.022 + rand() * 0.03;
      b.setAttribute('color', new THREE.BufferAttribute(new Float32Array(b.attributes.position.count * 3).fill(tone), 3));
      boxes.push(b);
      x += w + 0.5 + rand() * 4;
    }
  }
  const buildings = new THREE.Mesh(
    mergeGeometries(boxes),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, emissive: 0xffffff, emissiveMap: windows(renderer), emissiveIntensity: 0.8, envMapIntensity: 0.03 })
  );
  group.add(buildings);

  // ---- the street lamp over the bike ----
  const LAMP = new THREE.Vector3(-0.8, 0, KERB - 0.45); // the pole, on the pavement by the bike's front wheel
  const lampMetal = new THREE.MeshStandardMaterial({ color: 0x2d3034, metalness: 0.6, roughness: 0.5, envMapIntensity: 0.6 });
  const LAMP_COL = new THREE.Color(0xffc890);
  const lensMat = new THREE.MeshBasicMaterial({ color: LAMP_COL.clone().multiplyScalar(4), toneMapped: false, side: THREE.DoubleSide });
  const near = lampParts(1);
  const lamp = new THREE.Mesh(near.metal, lampMetal);
  lamp.position.copy(LAMP);
  const lens = new THREE.Mesh(near.lens, lensMat);
  lens.position.copy(LAMP);
  group.add(lamp, lens);

  const head = new THREE.Vector3(LAMP.x, POLE_H - 0.2, LAMP.z + ARM);
  const spot = new THREE.SpotLight(LAMP_COL, 85, 0, 0.85, 0.7, 2);
  spot.position.copy(head);
  spot.target.position.set(0.2, 0, 0.25); // the pool centred on the bike
  spot.castShadow = !mobile;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.camera.near = 1;
  spot.shadow.camera.far = 10;
  spot.shadow.bias = -0.0004;
  spot.shadow.normalBias = 0.03;
  spot.shadow.radius = 4;
  group.add(spot, spot.target);

  // a faint shaft of light under the lamp: brightest at the lamp, fading
  // towards the ground and towards its edges
  const SHAFT_H = POLE_H - 0.25;
  const shaft = new THREE.Mesh(new THREE.ConeGeometry(1.8, SHAFT_H, 40, 1, true), new THREE.ShaderMaterial({
    uniforms: { uColor: { value: LAMP_COL }, uStrength: { value: 0.11 }, uH: { value: SHAFT_H } },
    vertexShader: /* glsl */ `
      uniform float uH;
      varying float vH;
      varying vec3 vN, vV;
      void main() {
        vH = position.y / uH + 0.5;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      varying float vH;
      varying vec3 vN, vV;
      void main() {
        float edge = pow(abs(dot(vN, vV)), 1.6);
        float a = uStrength * edge * (0.15 + 0.85 * vH * vH);
        gl_FragColor = vec4(uColor * a, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  }));
  shaft.position.set(head.x, SHAFT_H / 2 + 0.02, head.z);
  group.add(shaft);

  // ---- more lamps down the street: heads and pools, no real lights ----
  const others = [];
  for (let k = -4; k <= 4; k++) if (k) others.push([LAMP.x + k * 30, LAMP.z, 1]);
  for (let k = -4; k <= 3; k++) others.push([LAMP.x + 15 + k * 30, FAR_KERB + 0.45, -1]);
  for (const dir of [1, -1]) {
    const list = others.filter((o) => o[2] === dir);
    const parts = lampParts(dir);
    const poles = new THREE.InstancedMesh(parts.metal, lampMetal, list.length);
    const lenses = new THREE.InstancedMesh(parts.lens, lensMat, list.length);
    const m = new THREE.Matrix4();
    list.forEach(([x, z], i) => { m.makeTranslation(x, 0, z); poles.setMatrixAt(i, m); lenses.setMatrixAt(i, m); });
    group.add(poles, lenses);
  }
  const pools = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: glowTexture(), color: LAMP_COL.clone().multiplyScalar(0.3), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    others.length
  );
  const m4 = new THREE.Matrix4();
  others.forEach(([x, z, dir], i) => { m4.makeTranslation(x, 0.01, z + dir * ARM); pools.setMatrixAt(i, m4); });
  pools.renderOrder = 2;
  group.add(pools);

  // ---- sky and fill ----
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMaterial());
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  group.add(sky);
  const hemi = new THREE.HemisphereLight(0x6070a8, 0x1a1512, 0.25);
  group.add(hemi);

  const EVE_FOG = new THREE.Color(0x0f1422);
  const NIGHT_FOG = new THREE.Color(0x07080d);
  const fog = new THREE.Fog(EVE_FOG.clone(), 18, 150);

  return {
    group,
    fog,
    // the studio lights take these values in Road mode (see showroom.js):
    // dim and cool, so the street lamp is the light that matters
    light: {
      key: { color: new THREE.Color(0x8ea2d8), intensity: 0.16 },
      rim: { color: new THREE.Color(0xa9b9e2), intensity: 0.55, position: new THREE.Vector3(3, 4, -4) },
      envIntensity: 0.2,
    },
    // bloom stays on here, so the lamps glow in the evening too
    bloom: 0.32,
    setShadows(on) { spot.castShadow = on && !mobile; },
    update(n) {
      sky.material.uniforms.uNight.value = n;
      hemi.intensity = THREE.MathUtils.lerp(0.25, 0.08, n);
      buildings.material.emissiveIntensity = THREE.MathUtils.lerp(0.8, 1.1, n);
      fog.color.lerpColors(EVE_FOG, NIGHT_FOG, n);
    },
  };
}

// The side stand, in the bike holder's space: from under the left footpeg
// down to the ground, so a bike leaned by `lean` (radians, onto its left
// side) rests on it.
export function createSideStand(lean) {
  const top = new THREE.Vector3(0.06, 0.27, 0.12);
  const fz = 0.36;
  const foot = new THREE.Vector3(-0.16, fz * Math.tan(lean) + 0.012, fz);
  const mat = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0.7, roughness: 0.45 });
  const g = new THREE.Group();
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, top.distanceTo(foot), 10), mat);
  leg.position.copy(top).add(foot).multiplyScalar(0.5);
  leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(foot).normalize());
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.032, 0.012, 14), mat);
  pad.position.set(foot.x, foot.y - 0.006, foot.z);
  pad.rotation.x = -lean; // flat on the ground once the bike leans
  g.add(leg, pad);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
