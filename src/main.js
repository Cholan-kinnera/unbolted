import './ui/fonts.js';
import './ui/sections.css';
import * as THREE from 'three';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

import { createRenderer, isMobile } from './scene/renderer.js';
import { setupEnvironment } from './scene/environment.js';
import { createLoader, createPreloadManager, loadGLB } from './scene/loader.js';
import { buildParts, applyExplode, groundAndCenter, partWorldPosition } from './scene/parts.js';
import { createPicker } from './scene/picking.js';
import { BIKE_PARTS, HELMET_PARTS, DETAIL_STOPS } from './config/parts.js';
import { fixBikeMaterials, fixDecals, applyEdition, EDITIONS } from './config/finish.js';
import { state } from './animations/state.js';
import { buildTimeline } from './animations/timeline.js';
import { createIntro } from './animations/hero.js';
import { setupParallax } from './animations/parallax.js';
import { setupStory } from './animations/story.js';
import { createLabels } from './ui/labels.js';
import { initSound, whoosh, rev } from './audio/sound.js';
import { createPreloader } from './ui/preloader.js';
import { initCursor } from './ui/cursor.js';

initCursor();
initSound(document.getElementById('sound-toggle'));

gsap.registerPlugin(ScrollTrigger);
history.scrollRestoration = 'manual';
window.scrollTo(0, 0);

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const HELMET_SCALE = 2.6;
const HELMET_LIFT = 0.22; // floats just above the ground so its shadow reads

// ---------- smooth scroll: Lenis driven by GSAP's ticker ----------
// One clock for everything: Lenis advances on gsap.ticker and tells
// ScrollTrigger to update on each scroll, so scrubbed tweens and the smooth
// scroll position never disagree by a frame.
const lenis = reducedMotion ? null : new Lenis({ lerp: 0.085, wheelMultiplier: 0.9, anchors: true });
if (lenis) {
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
  lenis.stop(); // locked until the preloader is gone
}
document.getElementById('to-top').addEventListener('click', (e) => {
  e.preventDefault();
  lenis ? lenis.scrollTo(0, { duration: 2.4 }) : window.scrollTo({ top: 0 });
});

// ---------- scene graph ----------
// stage (cursor parallax)
//   bikeIntro (time-based intro rotation)
//     bikeRig (idle drift + ride-off for the helmet transition)
//       bike model
//   helmetRig (scale/drop-in)
//     helmet model
const canvas = document.getElementById('webgl');
const { renderer, scene, camera, dispose } = createRenderer(canvas);
setupEnvironment(renderer, scene);

const stage = new THREE.Group();
const bikeIntro = new THREE.Group();
const bikeRig = new THREE.Group();
const helmetRig = new THREE.Group();
helmetRig.visible = false;
stage.add(bikeIntro, helmetRig);
bikeIntro.add(bikeRig);
scene.add(stage);

const labels = createLabels(document.getElementById('labels'));
let hoveredId = null;
const picker = createPicker(camera, canvas, (part) => (hoveredId = part ? part.id : null));

let bikeParts = [];
let helmetParts = [];
let wheels = [];
let story = null;

// ---------- loading ----------
const preloader = createPreloader();
const manager = createPreloadManager(() => {});
const loader = createLoader(manager);

async function loadBike() {
  const gltf = await loadGLB(loader, '/models/h2.glb', (p) => preloader.set(p * 0.95));
  const model = gltf.scene;
  fixBikeMaterials(model);
  bikeParts = buildParts(model, BIKE_PARTS);
  applyEdition(model, EDITIONS[0]); // Carbon Black
  groundAndCenter(model);
  await warmUp(model);
  bikeRig.add(model);
  wheels = bikeParts.filter((p) => p.spin);
  labels.add('bike', bikeParts);

  // Precompute world-space positions the camera needs: the assembled centre,
  // and each detail stop's part at full explode.
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const bikeCenter = box.getCenter(new THREE.Vector3());
  applyExplode(bikeParts, 1);
  model.updateMatrixWorld(true);
  const detailStops = DETAIL_STOPS.map((s) => {
    const part = bikeParts.find((p) => p.id === s.part);
    return { ...s, pos: part ? partWorldPosition(part).clone() : bikeCenter.clone() };
  });
  applyExplode(bikeParts, 0);

  state.target.x = bikeCenter.x;
  state.target.y = bikeCenter.y;
  state.target.z = bikeCenter.z;
  return { bikeCenter, detailStops };
}

// Compile shaders and upload textures before a model is first drawn, so it
// doesn't cause a frame hitch mid-scroll. compileAsync uses the
// KHR_parallel_shader_compile extension where available.
async function warmUp(object) {
  await renderer.compileAsync(object, camera, scene);
  object.traverse((o) => {
    for (const m of o.material ? [].concat(o.material) : []) {
      for (const v of Object.values(m)) if (v && v.isTexture) renderer.initTexture(v);
    }
  });
}

// Helmet: lazy-loaded when the visitor reaches the detail section, so it
// never competes with the bike for first-load bandwidth.
let helmetPromise = null;
function loadHelmet() {
  if (helmetPromise) return helmetPromise;
  helmetPromise = loadGLB(createLoader(), '/models/helmet.glb').then(async (gltf) => {
    const model = gltf.scene;
    fixDecals(model);
    helmetParts = buildParts(model, HELMET_PARTS);
    groundAndCenter(model);
    model.position.y += HELMET_LIFT / HELMET_SCALE;
    model.rotation.y = -0.35; // a 3/4 view of the face by default
    await warmUp(model);
    helmetRig.add(model);
    labels.add('helmet', helmetParts);
  });
  helmetPromise.catch((err) => console.error('[helmet] failed to load', err));
  return helmetPromise;
}

// Where the camera should look during the helmet section. Computed from the
// helmet's known size, so the timeline can be built before the helmet loads.
const helmetFocus = new THREE.Vector3(0, HELMET_LIFT + 0.2 * HELMET_SCALE, 0);

// ---------- per-frame update ----------
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

// Sound cues fire from the animated state itself, so they land on the beat
// you see (scrub smoothing makes the visuals trail the scroll position).
// Each cue fires once as its value rises past `on`, and re-arms only after
// the value falls back below `off`.
function cue(on, off, play) {
  let armed = true;
  return (v) => {
    if (armed && v > on) { armed = false; play(); }
    else if (!armed && v < off) armed = true;
  };
}
const sfx = {
  explode: cue(0.04, 0.01, () => whoosh(1)), // parts fly apart
  rejoin: cue(0.1, 0.02, () => whoosh(0.75)), // ...and come back together
  rideOff: cue(0.02, 0.005, () => rev({ away: true })), // engine, then out of frame
  helmet: cue(0.04, 0.01, () => whoosh(0.8)), // the helmet unbolts
};
let explodePeak = 0;

function update(time) {
  // Nothing to draw while the story sections fully cover the canvas.
  if (story && !story.isSceneVisible()) return;

  // Bike: explode, spinning wheels, idle drift in the hero, ride-off.
  applyExplode(bikeParts, state.explode);
  const rideSpin = state.bikeOut * 24;
  for (const w of wheels) w.object.rotation.z = w.baseRotation.z + state.wheelSpin + rideSpin;
  bikeRig.rotation.y = Math.sin(time * 0.35) * 0.1 * state.heroIdle;
  bikeRig.position.x = -easeOut(state.bikeOut) * 7; // the front faces -X: it rides off forward
  bikeIntro.visible = state.bikeOut < 0.999;
  // sound cues
  sfx.explode(state.explode);
  explodePeak = state.explode > 0.97 ? 1 : state.explode < 0.02 ? 0 : explodePeak;
  sfx.rejoin(explodePeak ? 1 - state.explode : 0);
  sfx.rideOff(state.bikeOut);
  sfx.helmet(state.helmetExplode);

  // Helmet: drops in with a quarter turn, then its own explode.
  const hk = state.helmetIn;
  helmetRig.visible = hk > 0.001 && helmetParts.length > 0;
  if (helmetRig.visible) {
    const s = HELMET_SCALE * (0.55 + 0.45 * hk);
    helmetRig.scale.setScalar(s);
    helmetRig.position.y = (1 - hk) * 0.8;
    helmetRig.rotation.y = (1 - hk) * 1.6 + state.helmetSpin;
    applyExplode(helmetParts, state.helmetExplode);
  }

  // Camera on a sphere around the target.
  const { theta, phi, radius } = state.orbit;
  const t = state.target;
  camera.position.set(
    t.x + radius * Math.sin(phi) * Math.sin(theta),
    t.y + radius * Math.cos(phi),
    t.z + radius * Math.sin(phi) * Math.cos(theta)
  );
  camera.lookAt(t.x, t.y, t.z);
  stage.updateMatrixWorld();

  // Hover only where it makes sense: an exploded bike, or the helmet on stage.
  const bikeHover = state.explode > 0.15 && state.bikeOut < 0.05;
  picker.setTargets(bikeHover ? bikeParts : helmetRig.visible && hk > 0.9 ? helmetParts : []);
  picker.update();

  // Labels track their parts.
  if (state.bikeLabels > 0.001 && state.bikeOut < 0.2) labels.update('bike', camera, state.bikeLabels * (1 - state.bikeOut * 5), hoveredId);
  else labels.hide('bike');
  if (helmetRig.visible && state.helmetLabels > 0.001) labels.update('helmet', camera, state.helmetLabels, hoveredId);
  else labels.hide('helmet');

  renderer.render(scene, camera);
}

// ---------- boot ----------
async function boot() {
  let bike;
  try {
    bike = await loadBike();
  } catch (err) {
    preloader.fail(err);
    return;
  }

  buildTimeline({
    mobile: isMobile,
    detailStops: bike.detailStops,
    bikeCenter: bike.bikeCenter,
    helmetFocus,
  });

  ScrollTrigger.create({
    trigger: '[data-section="detail"]',
    start: 'top bottom',
    once: true,
    onEnter: loadHelmet,
  });

  story = setupStory({ mobile: isMobile, reducedMotion });
  setupParallax(stage, { strength: isMobile ? 0 : 0.07 });
  const intro = createIntro(bikeIntro); // sets the opening state now
  gsap.ticker.add((time) => update(time));
  update(0); // render once behind the preloader so the first frame is ready

  await preloader.done({ onReveal: () => intro.play() });
  lenis?.start();
  ScrollTrigger.refresh();
}

boot();

// Free GPU memory when the page is being thrown away (bfcache-safe).
window.addEventListener('pagehide', (e) => {
  if (!e.persisted) dispose();
});

// Handy while mapping parts: window.__unbolted.state etc. in the console.
if (import.meta.env.DEV) window.__unbolted = { state, scene, camera, lenis, get bikeParts() { return bikeParts; }, get helmetParts() { return helmetParts; } };
