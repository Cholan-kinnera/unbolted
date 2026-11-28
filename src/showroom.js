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
import { initSound, whoosh, rev, tick as relayTick, setNight as soundNight } from './audio/sound.js';
import gsap from 'gsap';

import { createRenderer, isMobile } from './scene/renderer.js';
import { setupEnvironment } from './scene/environment.js';
import { createLoader, loadGLB } from './scene/loader.js';
import { buildParts, applyExplode, groundAndCenter, partWorldPosition } from './scene/parts.js';
import { BIKE_PARTS, HELMET_PARTS } from './config/parts.js';
import { EDITIONS, formatPrice, fixBikeMaterials, fixDecals, applyEdition, setBlinkers } from './config/finish.js';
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
const HOME = { bike: { pos: [-3.4, 1.35, 3.6], target: [0, 0.55, 0] }, helmet: { pos: [-2.4, 1.3, 2.9], target: [0, 0.62, 0] } };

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
  if (spinOn && !focused) resumeTimer = setTimeout(() => (controls.autoRotate = true), 3500);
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
  await renderer.compileAsync(holder, camera, scene);
  models[kind] = { holder, root, parts };
  if (kind === 'bike') {
    const rig = createNightRig(root, parts, { shadows: !isMobile });
    root.userData.onBlink = (lit) => { rig.setBlink(lit); relayTick(lit); };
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
  controls.minDistance = kind === 'bike' ? 2.2 : 1.3;
  controls.maxDistance = kind === 'bike' ? 7.5 : 4.5;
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
  if (spinOn) resumeTimer = setTimeout(() => (controls.autoRotate = true), 1600);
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
let lightsOn = false;
// ---------- night mode ----------
// Studio lights down, headlight beam, tail light and blinker glow, bloom.
const NIGHT_BG = new THREE.Color(0x040405);
const night = { v: 0 };
let nightOn = false;
let composer = null;
let bloom = null;
const DAY = { key: env.key.intensity, rim: env.rim.intensity, envI: scene.environmentIntensity, ground: env.ground.material.opacity };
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
  if (on && !instant) setTimeout(rev, 900); // the headlight comes on with the engine
  gsap.to(night, { v: on ? 1 : 0, duration: instant ? 0 : on ? 2.4 : 1.6, ease: on ? 'power2.inOut' : 'power2.out', overwrite: true });
}
nightBtn.addEventListener('click', () => setNight(!nightOn));
function applyNight() {
  const n = night.v;
  env.key.intensity = THREE.MathUtils.lerp(DAY.key, 0.06, n);
  env.rim.intensity = THREE.MathUtils.lerp(DAY.rim, 0.35, n); // faint cold moonlight edge
  scene.environmentIntensity = THREE.MathUtils.lerp(DAY.envI, 0.045, n);
  env.ground.material.opacity = DAY.ground * (1 - n);
  renderer.setClearColor(NIGHT_BG, n);
  models.bike?.rig?.update(current === 'bike' ? n : 0);
  if (bloom) bloom.strength = n * 0.45;
}

function setLights(on) {
  lightsOn = on;
  if (models.bike) setBlinkers(models.bike.root, on);
  lightsBtn.classList.toggle('is-on', on);
  lightsBtn.setAttribute('aria-pressed', on);
}
lightsBtn.addEventListener('click', () => setLights(!lightsOn));
document.getElementById('tool-reset').addEventListener('click', () => {
  closeInfo();
  setExplode(false);
  setCamera(current);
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
    if (tab.dataset.model === 'helmet') { if (nightOn) setNight(false); if (lightsOn) setLights(false); }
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
function tick() {
  controls.update();
  const m = models[current];
  if (m) {
    applyExplode(m.parts, explode.v);
    m.root.position.y = m.root.userData.ground + m.root.userData.explodeLift * explode.v;
  }
  if (current === 'bike' && m) {
    const spin = explode.v * Math.PI * 2;
    for (const p of m.parts) if (p.spin) p.object.rotation.z = p.baseRotation.z + spin;
  }
  stage.updateMatrixWorld();
  updateHotspots();
  applyNight();
  if (composer && night.v > 0.001) composer.render();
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
  if (new URLSearchParams(location.search).get('mode') === 'night') setTimeout(() => setNight(true), 600);
  // warm the helmet in the background once the bike is up
  setTimeout(() => loadModel('helmet').catch(() => {}), 2500);
}
boot();

if (import.meta.env.DEV) window.__showroom = { scene, camera, controls, models };
