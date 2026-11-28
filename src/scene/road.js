import * as THREE from 'three';

// Road mode scenery: a mountain pass at dusk, generated entirely in code (no
// textures or models to download).
//
//   - the road: two lanes along the bike's X axis, bending away at both ends,
//     with an asphalt texture drawn on a canvas (grain, edge lines, dashes)
//   - a guardrail on the valley side
//   - terrain: a rock wall rising behind the camera side, the valley falling
//     away beyond the guardrail, ridges far off, all flat-shaded
//   - a gradient sky with a low sun that turns to night with stars
//   - fog in the horizon colour, so distance reads as haze
//
// Axes as the bike: front is -X, +Z is the bike's left side (the default
// camera side). The bike sits at the origin in the near lane.

const HALF = 3.6; // half the road width (two 3.6 m lanes)
const CENTRE = -1.75; // the road's centre line in Z: the bike is in the near lane
const RAIL = -(HALF + 0.75); // guardrail offset from the centre line (valley side)

// the road's centre line: straight past the bike, bending away at each end
export function bendZ(x) {
  if (x < -12) return CENTRE + 0.0042 * (x + 12) * (x + 12);
  if (x > 12) return CENTRE - 0.0034 * (x - 12) * (x - 12);
  return CENTRE;
}

// small, fast value noise (2D) and fractal sum, enough for hills
function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 4) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; }
  return s;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// height of the land at (x, z): flat by the road, a rock wall on the near
// side, a valley and far ridges beyond the guardrail
function height(x, z) {
  const d = z - bendZ(x); // signed distance from the centre line (+ = near side)
  if (d > 0) {
    const w = d - (HALF + 1.6);
    if (w <= 0) return -0.03;
    return w * 1.15 * smooth(0, 4, w) + fbm(x * 0.12, z * 0.12) * 3.2 * smooth(0, 6, w) - 0.03;
  }
  const v = -d - (HALF + 1.4);
  if (v <= 0) return -0.03;
  const drop = -Math.min(v, 40) * 0.42; // the valley falls away
  const ridge = (fbm(x * 0.012 + 3.1, z * 0.012, 5) - 0.32) * 120 * smooth(50, 170, v);
  return drop + Math.max(ridge, -10) + fbm(x * 0.08, z * 0.08) * 1.5 * smooth(0, 8, v) - 0.03;
}

function asphaltTexture(renderer) {
  // 8 m of road along U (1024 px), the full width across V (256 px)
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#2b2b2e';
  g.fillRect(0, 0, 1024, 256);
  const img = g.getImageData(0, 0, 1024, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 34 + (Math.random() < 0.02 ? 30 : 0);
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // worn tyre tracks: slightly darker, smoother bands in each lane
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (const v of [0.18, 0.34, 0.66, 0.82]) g.fillRect(0, v * 256 - 9, 1024, 18);
  // edge lines and a dashed centre line (3 m dash, 5 m gap)
  g.fillStyle = 'rgba(236,232,220,0.85)';
  g.fillRect(0, 6, 1024, 5);
  g.fillRect(0, 245, 1024, 5);
  g.fillRect(0, 126, 384, 5);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

function skyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uSun: { value: new THREE.Vector3() }, uNight: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        p.z = p.w * 0.99999; // always just inside the far plane
        gl_Position = p;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform float uNight;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        // dusk: warm horizon, lilac band, deep blue overhead
        vec3 hor = vec3(1.0, 0.46, 0.22), mid = vec3(0.42, 0.27, 0.42), zen = vec3(0.05, 0.08, 0.2);
        vec3 col = mix(hor, mid, smoothstep(0.0, 0.16, h));
        col = mix(col, zen, smoothstep(0.12, 0.62, h));
        col = mix(col, hor * 0.45, smoothstep(0.0, -0.12, h));
        float s = max(dot(d, normalize(uSun)), 0.0);
        col += vec3(1.0, 0.5, 0.2) * pow(s, 6.0) * 0.55 + vec3(1.0, 0.8, 0.55) * smoothstep(0.9990, 0.9995, s) * 3.0;
        // night: near-black blue with a faint glow on the horizon
        vec3 n = mix(vec3(0.03, 0.035, 0.06), vec3(0.006, 0.008, 0.02), smoothstep(0.0, 0.5, h));
        col = mix(col, n, uNight);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

export function createRoad(renderer, { mobile = false } = {}) {
  const group = new THREE.Group();
  group.visible = false;

  // ---- road surface: a strip that follows the bend ----
  const segs = mobile ? 120 : 220;
  const L = 220;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const x = -L / 2 + (i / segs) * L;
    const zc = bendZ(x);
    // keep the strip at right angles to the bend
    const dz = (bendZ(x + 0.5) - bendZ(x - 0.5));
    const nx = -dz, nz = 1, nl = Math.hypot(nx, nz);
    for (const s of [-1, 1]) {
      pos.push(x + (nx / nl) * HALF * s, 0, zc + (nz / nl) * HALF * s);
      uv.push(x / 8, s > 0 ? 1 : 0);
    }
    if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  roadGeo.setIndex(idx);
  roadGeo.computeVertexNormals();
  const road = new THREE.Mesh(roadGeo, new THREE.MeshStandardMaterial({ map: asphaltTexture(renderer), roughness: 0.88, metalness: 0, envMapIntensity: 0.35 }));
  road.receiveShadow = true;
  group.add(road);

  // ---- terrain ----
  const tw = 460, td = 340;
  const terrainGeo = new THREE.PlaneGeometry(tw, td, mobile ? 110 : 220, mobile ? 80 : 160);
  terrainGeo.rotateX(-Math.PI / 2);
  terrainGeo.translate(0, 0, -td / 2 + 70); // from z = +70 (the wall) to -270 (the far ridges)
  const tp = terrainGeo.attributes.position;
  const colors = new Float32Array(tp.count * 3);
  const grass = new THREE.Color(0x3a4a2c), rock = new THREE.Color(0x6a5d52), far = new THREE.Color(0x2c3640), dirt = new THREE.Color(0x4a3e33);
  const c = new THREE.Color();
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i);
    const y = height(x, z);
    tp.setY(i, y);
    const d = z - bendZ(x);
    if (d > HALF + 1.6) c.copy(dirt).lerp(rock, smooth(0.5, 3, d - HALF - 1.6) * (0.6 + 0.4 * vnoise(x * 0.3, z * 0.3)));
    else if (d > -(HALF + 1.4)) c.copy(dirt);
    else c.copy(grass).lerp(far, smooth(40, 200, -d)).lerp(rock, smooth(25, 60, y) * 0.5);
    c.offsetHSL(0, 0, (vnoise(x * 0.5, z * 0.5) - 0.5) * 0.05);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: true, envMapIntensity: 0.2 }));
  group.add(terrain);

  // ---- guardrail: posts and a W-beam ribbon along the valley edge ----
  const railFrom = -70, railTo = 70, step = 2.5;
  const postCount = Math.floor((railTo - railFrom) / step) + 1;
  const steel = new THREE.MeshStandardMaterial({ color: 0x9a9ea3, metalness: 0.75, roughness: 0.42, envMapIntensity: 0.6 });
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.78, 0.1), steel, postCount);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < postCount; i++) {
    const x = railFrom + i * step;
    m4.makeTranslation(x, 0.36, bendZ(x) + RAIL);
    posts.setMatrixAt(i, m4);
  }
  posts.castShadow = !mobile;
  group.add(posts);
  const rp = [], ri = [];
  const rsegs = 140;
  for (let i = 0; i <= rsegs; i++) {
    const x = railFrom + (i / rsegs) * (railTo - railFrom);
    const z = bendZ(x) + RAIL + 0.07;
    // a W profile: three rows of vertices, the middle one set back
    rp.push(x, 0.48, z, x, 0.6, z - 0.05, x, 0.72, z);
    if (i < rsegs) {
      const a = i * 3;
      ri.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
  }
  const railGeo = new THREE.BufferGeometry();
  railGeo.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  railGeo.setIndex(ri);
  railGeo.computeVertexNormals();
  const rail = new THREE.Mesh(railGeo, steel.clone());
  rail.material.side = THREE.DoubleSide;
  group.add(rail);

  // ---- sky, sun, stars ----
  const sunDir = new THREE.Vector3(0.45, 0.07, -0.89).normalize(); // low, behind the bike from the default view
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMaterial());
  sky.material.uniforms.uSun.value.copy(sunDir);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  group.add(sky);
  const starCount = mobile ? 500 : 1400;
  const sp = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const u = Math.random() * Math.PI * 2, v = 0.06 + Math.random() * 0.94;
    const r = Math.sqrt(1 - v * v);
    sp.set([Math.cos(u) * r * 380, v * 380, Math.sin(u) * r * 380], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xdfe6ff, size: mobile ? 1.6 : 1.3, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  stars.frustumCulled = false;
  group.add(stars);

  // ---- light: a hemisphere fill (the sun is the scene's rim light) ----
  const hemi = new THREE.HemisphereLight(0x8a7fb0, 0x3a2a22, 0.9);
  group.add(hemi);

  const DUSK_FOG = new THREE.Color(0xa86a5c);
  const NIGHT_FOG = new THREE.Color(0x070910);
  const fog = new THREE.Fog(DUSK_FOG.clone(), 30, 340);

  return {
    group,
    fog,
    sunDir,
    // the studio lights take these values in Road mode (see showroom.js)
    light: {
      key: { color: new THREE.Color(0xffc9a0), intensity: 1.15 },
      rim: { color: new THREE.Color(0xff9a5a), intensity: 3.2, position: sunDir.clone().multiplyScalar(10) },
      envIntensity: 0.32,
    },
    update(n) {
      sky.material.uniforms.uNight.value = n;
      stars.material.opacity = smooth(0.45, 1, n) * 0.9;
      stars.visible = n > 0.45;
      hemi.intensity = THREE.MathUtils.lerp(0.9, 0.14, n); // a little moonlight keeps the land readable
      fog.color.lerpColors(DUSK_FOG, NIGHT_FOG, n);
    },
  };
}
