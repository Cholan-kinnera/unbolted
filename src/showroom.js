import './ui/fonts.js';
import './ui/sections.css';
import './ui/showroom.css';
import { el as dom } from './ui/el.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createNightRig } from './scene/nightRig.js';
import { initSound, whoosh, rev, chirp, tick as relayTick, setNight as soundNight, setRoad as soundRoad, engine } from './audio/sound.js';
import gsap from 'gsap';

import { createRenderer, isMobile } from './scene/renderer.js';
import { setupEnvironment } from './scene/environment.js';
import { createLoader, loadGLB } from './scene/loader.js';
import { buildParts, applyExplode, groundAndCenter, partWorldPosition } from './scene/parts.js';
import { BIKE_PARTS, HELMET_PARTS } from './config/parts.js';
import { EDITIONS, formatPrice, fixBikeMaterials, fixDecals, applyEdition, setBlinkers, prepareBlinkers } from './config/finish.js';
import { createPreloader } from './ui/preloader.js';
import { initCursor } from './ui/cursor.js';

initCursor();
initSound(document.getElementById('sound-toggle'));

// 360° showroom: the bike (or helmet) on a lit podium. Orbit controls with
// damping and idle auto-rotate, paint editions, an animated "unbolt" (explode)
// toggle, and hotspots that fly the camera to a feature. Each hotspot has a
// `view`: the direction (world space, +Z = the bike's left side, -X = front)
// the camera looks from, so the feature isn't hidden behind bodywork.

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const HELMET_SCALE = 2.6;
const HOME = {
  bike: { pos: [-3.4, 1.35, 3.6], target: [0, 0.55, 0] },
  helmet: { pos: [-2.4, 1.3, 2.9], target: [0, 0.62, 0] },
  // low three-quarter, under the street lamp; further back on a narrow
  // screen, so the bike clears the switchgear at the sides
  road: innerWidth < 768
    ? { pos: [-8.2, 1.6, 7.3], target: [0.25, 1.0, -0.3] }
    : { pos: [-6.0, 1.45, 5.2], target: [-0.2, 1.15, -0.3] },
};

const HOTSPOTS = {
  bike: [
    { part: 'engine', view: [0.25, 0.2, 1], title: 'Supercharged 998 cc', text: 'A centrifugal supercharger feeds an inline-four for 228 hp, delivered in one unbroken surge.' },
    { part: 'front_wheel', view: [-0.7, 0.15, 1], title: 'Radial monobloc brakes', text: 'Twin 330 mm discs with cornering ABS that reads your lean angle a hundred times a second.' },
    { part: 'front_fairing', view: [-1, 0.3, 0.4], title: 'Ram-air intake', text: 'The nose intake feeds the supercharger directly. The faster you go, the harder it breathes.' },
    { part: 'cockpit', view: [-0.6, 0.9, 0.35], title: '6.5″ TFT cockpit', text: 'Ride modes, launch control and lean-angle telemetry, readable in direct sun.' },
    { part: 'swingarm', view: [0.8, 0.2, -1], title: 'Single-sided swingarm', text: 'Lighter, stiffer, and it leaves the rear wheel on full display.' },
  ],
  helmet: [
    { part: 'shell', view: [-1, 0.4, 0.2], title: 'Carbon shell', text: 'A carbon composite shell spreads impact energy across a wide area.' },
    { part: 'peak', view: [-0.3, 0.6, 1], title: 'Adjustable peak', text: 'Cuts glare and deflects roost. Breakaway screws release it in a fall.' },
    { part: 'vents', view: [0.2, 0.3, 1], title: 'Through-flow vents', text: 'Intake and exhaust ports move air across the head at any speed.' },
    { part: 'padding', view: [-0.2, 0.05, 1], title: 'Washable liner', text: 'Removable, antibacterial cheek pads and liner for a tailored fit.' },
  ],
};

const SPECS = {
  bike: [
    ['Engine', '998 cc inline-four, supercharged'],
    ['Power', '228 hp @ 11,500 rpm'],
    ['Torque', '141 Nm @ 11,000 rpm'],
    ['0–100 km/h', '2.6 s'],
    ['Top speed', '299 km/h (limited)'],
    ['Frame', 'Steel trellis'],
    ['Front', '43 mm USD fork, 2 × 330 mm discs'],
    ['Rear', 'Single-sided swingarm, 200/55 ZR17'],
    ['Fuel', '17 litres'],
    ['Seat height', '825 mm'],
  ],
  helmet: [
    ['Shell', 'Carbon composite'],
    ['Sizes', 'XS – XXL, two shell sizes'],
    ['Weight', '1,150 g (M)'],
    ['Vents', '6 intake, 4 exhaust'],
    ['Liner', 'Removable, washable'],
    ['Closure', 'Double-D ring'],
  ],
};

// ---------- renderer, scene, podium ----------
const canvas = document.getElementById('webgl');
const { renderer, scene, camera } = createRenderer(canvas);
camera.fov = isMobile ? 46 : 34;
camera.updateProjectionMatrix();
const env = setupEnvironment(renderer, scene);
env.ground.position.y = 0.001;
env.ground.material.opacity = 0.5;
scene.environmentIntensity = 0.55; // moodier than the scroll page: the podium light does the work

const podium = new THREE.Group();
const disc = new THREE.Mesh(
  new THREE.CylinderGeometry(1.62, 1.66, 0.06, 96),
  new THREE.MeshStandardMaterial({ color: 0x050506, metalness: 0.2, roughness: 0.6, envMapIntensity: 0.3 })
);
disc.position.y = -0.03;
disc.receiveShadow = true;
const ring = new THREE.Mesh(
  new THREE.TorusGeometry(1.64, 0.006, 8, 160),
  new THREE.MeshBasicMaterial({ color: 0x37e27d, transparent: true, opacity: 0.8 })
);
ring.rotation.x = Math.PI / 2;
ring.position.y = 0.001;
podium.add(disc, ring);
scene.add(podium);

const stage = new THREE.Group();
scene.add(stage);

// ---------- controls ----------
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.enablePan = false;
controls.rotateSpeed = 0.7;
controls.zoomSpeed = 0.8;
controls.minPolarAngle = 0.35;
controls.maxPolarAngle = Math.PI / 2 - 0.04; // never below the podium
controls.autoRotate = !reducedMotion;
controls.autoRotateSpeed = 0.7;

let resumeTimer = 0;
controls.addEventListener('start', () => {
  controls.autoRotate = false;
  clearTimeout(resumeTimer);
  hideHint();
});
controls.addEventListener('end', () => {
  clearTimeout(resumeTimer);
  if (spinOn && !focused && !roadOn) resumeTimer = setTimeout(() => (controls.autoRotate = !roadOn), 3500);
});

// ---------- models ----------
const loader = createLoader();
const models = { bike: null, helmet: null };
let current = 'bike';
let explode = { v: 0 };
let focused = null;
let spinOn = !reducedMotion;
let edition = EDITIONS.find((e) => e.id === new URLSearchParams(location.search).get('edition')) || EDITIONS[0];

async function loadModel(kind, onProgress) {
  if (models[kind]) return models[kind];
  const gltf = await loadGLB(loader, kind === 'bike' ? '/models/h2.glb' : '/models/helmet.glb', onProgress);
  const root = gltf.scene;
  if (kind === 'bike') fixBikeMaterials(root);
  else fixDecals(root);
  const parts = buildParts(root, kind === 'bike' ? BIKE_PARTS : HELMET_PARTS);
  groundAndCenter(root);
  // How far the exploded model would sink below the turntable (the helmet's
  // padding drops down): lift the model by that much as it comes apart.
  applyExplode(parts, 1);
  root.updateMatrixWorld(true);
  const sink = Math.max(0, -new THREE.Box3().setFromObject(root).min.y);
  applyExplode(parts, 0);
  root.userData.ground = root.position.y;
  root.userData.explodeLift = sink > 0 ? sink + 0.01 : 0;
  const holder = new THREE.Group();
  holder.add(root);
  if (kind === 'helmet') {
    holder.scale.setScalar(HELMET_SCALE);
    root.rotation.y = -0.35;
    holder.position.y = 0.02;
  }
  if (kind === 'bike') prepareBlinkers(root); // before the first compile
  await renderer.compileAsync(holder, camera, scene);
  models[kind] = { holder, root, parts };
  if (kind === 'bike') {
    const rig = createNightRig(root, parts, { shadows: !isMobile });
    root.userData.onBlink = (lit, side) => { blinkLit = lit; rig.setBlink(lit, side); relayTick(lit); };
    models[kind].rig = rig;
  }
  return models[kind];
}

let camShiftTween = null;
function setCamera(kind, { instant = false } = {}) {
  // back to the home view: any explode lift of the view is undone by this
  camShiftTween?.kill();
  for (const m of Object.values(models)) if (m) m.camShift = 0;
  const h = HOME[kind];
  const dur = instant ? 0 : 1.4;
  gsap.to(camera.position, { x: h.pos[0], y: h.pos[1], z: h.pos[2], duration: dur, ease: 'power3.inOut', overwrite: 'auto' });
  gsap.to(controls.target, { x: h.target[0], y: h.target[1], z: h.target[2], duration: dur, ease: 'power3.inOut' });
  controls.minDistance = { bike: 2.2, road: 2.4, helmet: 1.3 }[kind];
  controls.maxDistance = { bike: 7.5, road: 10, helmet: 4.5 }[kind];
}

async function show(kind) {
  closeInfo();
  if (explode.v > 0) setExplode(false, true);
  const m = await loadModel(kind);
  if (current) whoosh(0.8);
  current = kind;
  stage.clear();
  stage.add(m.holder);
  gsap.fromTo(m.holder.rotation, { y: -0.9 }, { y: 0, duration: 1.6, ease: 'expo.out' });
  gsap.fromTo(m.holder.position, { y: (kind === 'helmet' ? 0.02 : 0) + 0.35 }, { y: kind === 'helmet' ? 0.02 : 0, duration: 1.2, ease: 'expo.out' });
  setCamera(kind);
  buildHotspots(kind);
  renderSpecs(kind);
  document.getElementById('sr-word').textContent = kind === 'bike' ? 'H1' : 'MX-1';
  document.getElementById('sr-name').innerHTML = kind === 'bike' ? 'Unbolted <em>H1</em>' : 'Unbolted <em>MX-1</em>';
  document.body.classList.toggle('sr-helmet', kind === 'helmet');
  updateEditionText();
  gsap.fromTo('.sr-title > *', { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: 0.9, stagger: 0.07, ease: 'power3.out' });
}

// ---------- editions ----------
const swatchBox = document.getElementById('sr-swatches');
for (const ed of EDITIONS) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.dataset.edition = ed.id;
  b.style.setProperty('--sw', ed.swatch);
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-label', ed.name);
  b.title = ed.name;
  b.addEventListener('click', () => setEdition(ed));
  swatchBox.append(b);
}

function setEdition(ed, { instant = false } = {}) {
  edition = ed;
  for (const b of swatchBox.children) {
    const on = b.dataset.edition === ed.id;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-checked', on);
  }
  if (models.bike) {
    applyEdition(models.bike.root, ed, {
      // tweens a THREE.Color (r, g, b) or a material ({ metalness })
      animate: instant ? null : (obj, to) => gsap.to(obj, { ...(to.isColor ? { r: to.r, g: to.g, b: to.b } : to), duration: 0.9, ease: 'power2.inOut' }),
    });
  }
  ring.material.color.set(ed.accent);
  document.documentElement.style.setProperty('--ed-accent', ed.accent);
  setParam('edition', ed.id);
  updateEditionText();
}

function updateEditionText() {
  const name = document.getElementById('sr-ed-name');
  const price = document.getElementById('sr-ed-price');
  if (current === 'bike') {
    name.textContent = edition.name;
    price.textContent = formatPrice(edition.price);
  } else {
    name.textContent = 'Carbon / Graphite';
    price.textContent = formatPrice(649);
  }
}

// ---------- explode ----------
const explodeBtn = document.getElementById('tool-explode');
function setExplode(on, instant = false) {
  if (!instant) whoosh(on ? 1 : 0.7);
  explodeBtn.classList.toggle('is-on', on);
  explodeBtn.setAttribute('aria-pressed', on);
  gsap.to(explode, { v: on ? 1 : 0, duration: instant ? 0 : on ? 2.2 : 1.6, ease: on ? 'power2.inOut' : 'power3.inOut', overwrite: true });
  // the model rises while exploded (see explodeLift): raise the view with it
  const m = models[current];
  if (m && !focused) {
    const shift = on ? m.root.userData.explodeLift * m.holder.scale.y * 0.5 : 0;
    const dy = shift - (m.camShift || 0);
    m.camShift = shift;
    if (dy) {
      const t = { v: 0 };
      let last = 0;
      camShiftTween?.kill();
      camShiftTween = gsap.to(t, {
        v: dy, duration: instant ? 0 : 2, ease: 'power2.inOut',
        onUpdate: () => { const step = t.v - last; last = t.v; controls.target.y += step; camera.position.y += step; },
      });
    }
  }
  if (current === 'helmet' && !focused) {
    const d = camera.position.distanceTo(controls.target);
    const k = on ? 1.3 : 1 / 1.3;
    const dir = camera.position.clone().sub(controls.target).normalize();
    gsap.to(camera.position, { x: `+=${dir.x * d * (k - 1)}`, z: `+=${dir.z * d * (k - 1)}`, duration: instant ? 0 : 2, ease: 'power2.inOut' });
  }
  if (current === 'bike') {
    // pull back a little so the exploded parts fit
    const d = camera.position.distanceTo(controls.target);
    const want = on ? Math.max(d, 5.6) : Math.min(d, 5.2);
    if (Math.abs(want - d) > 0.05 && !focused) {
      const dir = camera.position.clone().sub(controls.target).normalize();
      const to = controls.target.clone().addScaledVector(dir, want);
      gsap.to(camera.position, { x: to.x, y: to.y, z: to.z, duration: instant ? 0 : 1.6, ease: 'power2.inOut' });
    }
  }
}
explodeBtn.addEventListener('click', () => setExplode(!explodeBtn.classList.contains('is-on')));

// ---------- hotspots ----------
const hotLayer = document.getElementById('hotspots');
let hotspots = [];
let hotspotsOn = true;

function buildHotspots(kind) {
  hotLayer.innerHTML = '';
  const m = models[kind];
  hotspots = HOTSPOTS[kind]
    .map((h, i) => {
      const part = m.parts.find((p) => p.id === h.part);
      if (!part) return null;
      const el = document.createElement('button');
      el.className = 'hotspot';
      el.append(dom('span', { class: 'hs-dot' }, dom('b', {}, i + 1)), dom('span', { class: 'hs-label' }, h.title));
      el.setAttribute('aria-label', h.title);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        focusHotspot(i);
      });
      hotLayer.append(el);
      return { ...h, part, el, pos: new THREE.Vector3() };
    })
    .filter(Boolean);
}

const info = document.getElementById('sr-info');
function focusHotspot(i) {
  const h = hotspots[i];
  focused = h;
  controls.autoRotate = false;
  clearTimeout(resumeTimer);
  hideHint();
  partWorldPosition(h.part, h.pos);
  const dir = new THREE.Vector3(...h.view).normalize();
  const dist = current === 'bike' ? 2.3 + explode.v * 1.2 : 1.5;
  const to = h.pos.clone().addScaledVector(dir, dist);
  gsap.to(controls.target, { x: h.pos.x, y: h.pos.y, z: h.pos.z, duration: 1.3, ease: 'power3.inOut' });
  gsap.to(camera.position, { x: to.x, y: to.y, z: to.z, duration: 1.3, ease: 'power3.inOut' });
  for (const o of hotspots) o.el.classList.toggle('is-active', o === h);
  document.getElementById('sr-info-num').textContent = String(i + 1).padStart(2, '0');
  document.getElementById('sr-info-title').textContent = h.title;
  document.getElementById('sr-info-text').textContent = h.text;
  info.hidden = false;
  gsap.fromTo(info, { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: 'power3.out' });
}

function closeInfo(returnHome = false) {
  if (!focused) return;
  focused = null;
  for (const o of hotspots) o.el.classList.remove('is-active');
  gsap.to(info, { autoAlpha: 0, y: 10, duration: 0.3, onComplete: () => (info.hidden = true) });
  if (returnHome) setCamera(current);
  if (spinOn && !roadOn) resumeTimer = setTimeout(() => (controls.autoRotate = !roadOn), 1600);
}
document.getElementById('sr-info-close').addEventListener('click', () => closeInfo(true));
window.addEventListener('keydown', (e) => e.key === 'Escape' && closeInfo(true));

const tmpV = new THREE.Vector3();
const toCam = new THREE.Vector3();
function updateHotspots() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  for (const hs of hotspots) {
    partWorldPosition(hs.part, hs.pos);
    tmpV.copy(hs.pos).project(camera);
    // fade spots on the far side of the model (pointing away from the camera)
    toCam.copy(camera.position).sub(hs.pos).normalize();
    const out = hs.pos.clone().sub(controls.target).setY(0).normalize();
    const facing = out.lengthSq() < 0.01 ? 1 : THREE.MathUtils.clamp(out.dot(toCam) * 2 + 0.6, 0, 1);
    const visible = hotspotsOn && tmpV.z < 1 ? facing : 0;
    hs.el.style.transform = `translate(${(tmpV.x * 0.5 + 0.5) * w}px, ${(-tmpV.y * 0.5 + 0.5) * h}px)`;
    hs.el.style.opacity = visible;
    hs.el.style.pointerEvents = visible > 0.4 ? 'auto' : 'none';
  }
}

// ---------- tools ----------
const spinBtn = document.getElementById('tool-spin');
spinBtn.addEventListener('click', () => {
  spinOn = !spinOn;
  controls.autoRotate = spinOn && !focused;
  spinBtn.classList.toggle('is-on', spinOn);
  spinBtn.setAttribute('aria-pressed', spinOn);
});
const hsBtn = document.getElementById('tool-hotspots');
hsBtn.addEventListener('click', () => {
  hotspotsOn = !hotspotsOn;
  hsBtn.classList.toggle('is-on', hotspotsOn);
  hsBtn.setAttribute('aria-pressed', hotspotsOn);
  if (!hotspotsOn) closeInfo();
});
const lightsBtn = document.getElementById('tool-lights');
let blinkMode = 'off'; // off | left | right | hazard
let blinkLit = false;
// ---------- night mode ----------
// Studio lights down, headlight beam, tail light and blinker glow, bloom.
const NIGHT_BG = new THREE.Color(0x040405);
const night = { v: 0 };
let nightOn = false;
let composer = null;
let bloom = null;
const DAY = { key: env.key.intensity, rim: env.rim.intensity, envI: scene.environmentIntensity, ground: env.ground.material.opacity };
const STUDIO_LIGHT = {
  key: { color: env.key.color.clone(), intensity: DAY.key },
  rim: { color: env.rim.color.clone(), intensity: DAY.rim, position: env.rim.position.clone() },
  envIntensity: DAY.envI,
};
const MOON = new THREE.Color(0x9fc6ff);
function setParam(k, v) {
  const q = new URLSearchParams(location.search);
  if (v == null) q.delete(k); else q.set(k, v);
  history.replaceState(null, '', `?${q}`);
}
function ensureComposer() {
  if (composer) return;
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  // high threshold: only the LEDs and the lit beam bloom, not the paint
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0, 0.4, 0.5);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
  addEventListener('resize', () => composer.setSize(innerWidth, innerHeight));
}
const nightBtn = document.getElementById('tool-night');
function setNight(on, { instant = false } = {}) {
  nightOn = on;
  if (on) ensureComposer();
  document.body.classList.toggle('sr-night', on);
  nightBtn.classList.toggle('is-on', on);
  nightBtn.setAttribute('aria-pressed', on);
  setParam('mode', on ? 'night' : null);
  soundNight(on);
  if (on && !instant && !roadOn) setTimeout(rev, 900); // the headlight comes on with the engine
  gsap.to(night, { v: on ? 1 : 0, duration: instant ? 0 : on ? 2.4 : 1.6, ease: on ? 'power2.inOut' : 'power2.out', overwrite: true });
}
nightBtn.addEventListener('click', () => setNight(!nightOn));
function applyNight(rideOut) {
  const n = night.v;
  const base = roadOn ? road.light : STUDIO_LIGHT;
  env.key.color.copy(base.key.color);
  env.key.intensity = THREE.MathUtils.lerp(base.key.intensity, 0.06, n);
  env.rim.color.copy(base.rim.color).lerp(MOON, n);
  env.rim.intensity = THREE.MathUtils.lerp(base.rim.intensity, 0.35, n); // faint cold moonlight edge
  scene.environmentIntensity = THREE.MathUtils.lerp(base.envIntensity, 0.045, n);
  env.ground.material.opacity = DAY.ground * (1 - n);
  renderer.setClearColor(NIGHT_BG, n);
  if (roadOn && rideOut) {
    // the switchgear drives the lamps: dimmer at dusk, full at night
    road.update(n);
    models.bike?.rig?.update(n, { head: rideOut.head * (0.55 + 0.45 * n), tail: rideOut.powered ? 0.5 + 0.5 * n : 0 });
  } else {
    models.bike?.rig?.update(current === 'bike' ? n : 0);
  }
  if (bloom) bloom.strength = roadOn ? Math.max(road.bloom, n * 0.45) : n * 0.45;
}

function setBlink(mode) {
  blinkMode = mode;
  if (models.bike) setBlinkers(models.bike.root, mode);
  lightsBtn.classList.toggle('is-on', mode === 'hazard');
  lightsBtn.setAttribute('aria-pressed', mode === 'hazard');
  ride?.syncBlink(mode);
}
lightsBtn.addEventListener('click', () => setBlink(blinkMode === 'hazard' ? 'off' : 'hazard'));
document.getElementById('tool-reset').addEventListener('click', () => {
  closeInfo();
  setExplode(false);
  setCamera(roadOn ? 'road' : current);
});
const fullBtn = document.getElementById('tool-full');
if (!document.fullscreenEnabled) fullBtn.hidden = true;
fullBtn.addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
});

for (const tab of document.querySelectorAll('.sr-tabs button')) {
  tab.addEventListener('click', async () => {
    if (tab.dataset.model === current) return;
    if (tab.dataset.model === 'helmet') {
      if (roadOn) await setRoad(false);
      if (nightOn) setNight(false);
      if (blinkMode !== 'off') setBlink('off');
    }
    for (const t of document.querySelectorAll('.sr-tabs button')) {
      t.classList.toggle('is-active', t === tab);
      t.setAttribute('aria-selected', t === tab);
    }
    document.body.classList.add('sr-busy');
    try {
      await show(tab.dataset.model);
    } finally {
      document.body.classList.remove('sr-busy');
    }
  });
}

// ---------- road mode ----------
// The bike parked on a mountain pass at dusk, with working switchgear: start
// it, rev it against the limiter, lights and indicators, exhaust smoke.
// Everything for it loads on first use, so the showroom itself stays light.
const roadBtn = document.getElementById('tool-road');
const fade = document.getElementById('sr-fade');
let roadOn = false;
let roadBusy = false;
let road = null;
let ride = null;
let smoke = null;
let exhaustExit = null;
let sideStand = null;
const LEAN = 0.11; // radians: how far the bike leans onto its side stand
const smokeDir = new THREE.Vector3(1, 0.22, -0.05).normalize();
const smokeAt = new THREE.Vector3();
let lastRev = 0;
let lastThr = 0;

// the live engine, or where AudioWorklet is missing, a pre-rendered blip
const rideSound = {
  unlock: () => engine.load(),
  engine: {
    get crankTime() { return engine.crankTime; },
    set(o) {
      if (engine.ready) return engine.set(o);
      const t = performance.now();
      if (o.fire && o.throttle > 0.5 && lastThr <= 0.5 && t - lastRev > 2500) { rev(); lastRev = t; }
      lastThr = o.throttle || 0;
    },
  },
};

async function loadRoad() {
  const [{ createRoad, createSideStand }, { createSmoke, findExhaustExit }, { createRide }] = await Promise.all([
    import('./scene/road.js'),
    import('./scene/smoke.js'),
    import('./ride/ride.js'),
    import('./ui/ride.css'),
  ]);
  road = createRoad(renderer, { mobile: isMobile });
  scene.add(road.group);
  sideStand = createSideStand(LEAN);
  sideStand.visible = false;
  models.bike.holder.add(sideStand);
  smoke = createSmoke({ count: isMobile ? 24 : 60, reduced: reducedMotion });
  smoke.setViewport(renderer.domElement.height, camera.fov);
  addEventListener('resize', () => smoke.setViewport(renderer.domElement.height, camera.fov));
  scene.add(smoke.points);
  exhaustExit = findExhaustExit(models.bike.root, models.bike.parts);
  ride = createRide({
    mount: document.body,
    sound: rideSound,
    reduced: reducedMotion,
    actions: {
      setBlink,
      blinkLit: () => blinkLit,
      setHighBeam: (on) => models.bike.rig?.setHighBeam(on),
      puff: (s) => smoke.puff(s),
      chirp,
    },
  });
  ride.syncBlink(blinkMode);
}

const fadeTo = (v, d) => new Promise((r) => gsap.to(fade, { autoAlpha: v, duration: reducedMotion ? 0 : d, ease: 'power2.inOut', onComplete: r }));

async function setRoad(on) {
  if (on === roadOn || roadBusy || (on && current !== 'bike')) return;
  roadBusy = true;
  roadBtn.classList.toggle('is-on', on);
  roadBtn.setAttribute('aria-pressed', on);
  try {
    if (on) engine.load(); // a click is a gesture: the audio can start now
    if (on) ensureComposer();
    const loading = on && !road ? loadRoad() : null;
    await fadeTo(1, 0.35);
    await loading;
    roadOn = on;
    document.body.classList.toggle('sr-road', on);
    podium.visible = !on;
    road.group.visible = on;
    sideStand.visible = on;
    env.ground.visible = !on;
    // the street lamp casts the shadows on the road; the dim sky fill doesn't
    env.key.castShadow = on ? false : keyShadow;
    scene.fog = on ? road.fog : null;
    camera.near = on ? 0.08 : 0.05;
    camera.far = on ? 600 : 50;
    camera.updateProjectionMatrix();
    env.rim.position.copy((on ? road.light : STUDIO_LIGHT).rim.position);
    closeInfo();
    if (explode.v > 0) setExplode(false, true);
    if (!on && (blinkMode === 'left' || blinkMode === 'right')) setBlink('off');
    controls.autoRotate = on ? false : spinOn;
    controls.maxPolarAngle = on ? Math.PI / 2 - 0.02 : Math.PI / 2 - 0.04; // the road target sits at 1.15 m, so level is still above ground
    const h = on ? HOME.road : HOME.bike;
    gsap.killTweensOf(camera.position); // the studio's intro move would undo this view
    gsap.killTweensOf(controls.target);
    camera.position.set(...h.pos);
    controls.target.set(...h.target);
    controls.minDistance = on ? 2.4 : 2.2;
    controls.maxDistance = on ? 10 : 7.5;
    controls.update();
    ride.setActive(on);
    if (!on) models.bike.holder.rotation.x = 0;
    soundRoad(on);
    setParam('scene', on ? 'road' : null);
    await fadeTo(0, 0.8);
  } finally {
    roadBusy = false;
  }
}
roadBtn.addEventListener('click', () => setRoad(!roadOn));

// Road mode is the heaviest view: if frames run long for a couple of
// seconds, step quality down (pixel ratio, then shadows).
let slowFrames = 0;
const keyShadow = env.key.castShadow;
let quality = 0;
function watchFrame(dt) {
  if (!roadOn || quality >= 2) return;
  slowFrames = dt > 0.022 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
  if (slowFrames < 120) return;
  slowFrames = 0;
  quality++;
  if (quality === 1) {
    const pr = Math.min(renderer.getPixelRatio(), 1);
    renderer.setPixelRatio(pr);
    composer?.setPixelRatio(pr);
    smoke.setViewport(renderer.domElement.height, camera.fov);
  } else {
    road.setShadows(false);
  }
  if (import.meta.env.DEV) console.info('[road] quality step', quality);
}

// "More" panel (phones): the less-used tools live behind one button
const moreBtn = document.getElementById('tool-more');
const morePanel = document.getElementById('sr-more');
function setMore(open) {
  morePanel.classList.toggle('is-open', open);
  moreBtn.setAttribute('aria-expanded', open);
}
moreBtn.addEventListener('click', () => setMore(!morePanel.classList.contains('is-open')));
morePanel.addEventListener('click', (e) => { if (e.target.closest('#tool-reset, #tool-full')) setMore(false); });
document.addEventListener('pointerdown', (e) => {
  if (morePanel.classList.contains('is-open') && !morePanel.contains(e.target) && !moreBtn.contains(e.target)) setMore(false);
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') setMore(false); });

// specs drawer
const specsBox = document.getElementById('sr-specs');
const specsBtn = document.getElementById('sr-specs-toggle');
specsBtn.addEventListener('click', () => {
  const open = !specsBox.classList.contains('is-open');
  specsBox.classList.toggle('is-open', open);
  specsBtn.setAttribute('aria-expanded', open);
});
function renderSpecs(kind) {
  document.getElementById('sr-specs-list').replaceChildren(...SPECS[kind].map(([k, v]) => dom('div', {}, dom('dt', {}, k), dom('dd', {}, v))));
}

const hint = document.getElementById('sr-hint');
let hintHidden = false;
function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  gsap.to(hint, { autoAlpha: 0, duration: 0.6 });
}

// ---------- loop ----------
let lastFrame = performance.now();
function tick() {
  const nowMs = performance.now();
  const dt = Math.min(0.1, (nowMs - lastFrame) / 1000);
  lastFrame = nowMs;
  controls.update();
  const m = models[current];
  if (m) {
    applyExplode(m.parts, explode.v);
    m.root.position.y = m.root.userData.ground + m.root.userData.explodeLift * explode.v;
  }
  let rideOut = null;
  if (roadOn && m) {
    rideOut = ride.update(dt);
    // the engine rocks the bike on a blip and buzzes it at idle
    m.holder.rotation.x = LEAN + rideOut.roll; // parked on its side stand
    m.root.position.y += (Math.random() - 0.5) * rideOut.shake;
    smokeAt.copy(exhaustExit);
    m.root.localToWorld(smokeAt);
    smoke.setOrigin(smokeAt, smokeDir);
    smoke.setRate(rideOut.smokeRate);
    smoke.setNight(night.v);
    smoke.update(dt);
    watchFrame(dt);
  }
  if (current === 'bike' && m) {
    const spin = explode.v * Math.PI * 2;
    for (const p of m.parts) if (p.spin) p.object.rotation.z = p.baseRotation.z + spin;
  }
  stage.updateMatrixWorld();
  if (!roadOn) updateHotspots();
  applyNight(rideOut);
  if (composer && (night.v > 0.001 || roadOn)) composer.render();
  else renderer.render(scene, camera);
}

// ---------- boot ----------
async function boot() {
  const preloader = createPreloader();
  const h = HOME.bike;
  camera.position.set(h.pos[0] * 1.6, h.pos[1] + 1.2, h.pos[2] * 1.6);
  controls.target.set(...h.target);
  try {
    await loadModel('bike', (p) => preloader.set(p * 0.95));
  } catch (err) {
    preloader.fail(err);
    return;
  }
  setEdition(edition, { instant: true });
  await show('bike');
  gsap.ticker.add(tick);
  await preloader.done();
  gsap.from('.sr-dock', { autoAlpha: 0, y: 30, duration: 1.1, ease: 'expo.out' });
  gsap.from(['.sr-specs', '.sr-hint', '.nav'], { autoAlpha: 0, duration: 1.2, delay: 0.3 });
  const q = new URLSearchParams(location.search);
  if (q.get('mode') === 'night') setTimeout(() => setNight(true), 600);
  if (q.get('scene') === 'road') setRoad(true);
  // warm the helmet in the background once the bike is up
  setTimeout(() => loadModel('helmet').catch(() => {}), 2500);
}
boot();

if (import.meta.env.DEV) window.__showroom = { scene, camera, controls, models, renderer, get ride() { return ride; } };
