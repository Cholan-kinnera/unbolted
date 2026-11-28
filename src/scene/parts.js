import * as THREE from 'three';

// Turns a loaded GLB into an array of animatable parts using a part map from
// src/config/parts.js. Each part keeps its rest position so the explode can be
// written as  position = rest + offset * progress  (no accumulated drift).
export function buildParts(root, partMap, { scale = 1 } = {}) {
  const byName = new Map();
  root.traverse((o) => {
    // Multi-material parts load as a group with one child mesh per material
    // (PART_frame > PART_frame_1, PART_frame_2...). Keep only the top level.
    const insidePart = o.parent && o.parent.name.startsWith('PART_');
    if (o.name && o.name.startsWith('PART_') && !insidePart) byName.set(o.name.slice(5), o);
  });

  const parts = [];
  for (const def of partMap) {
    const object = byName.get(def.id);
    if (!object) {
      console.warn(`[parts] "${def.id}" not found in model; check src/config/parts.js`);
      continue;
    }
    const meshes = [];
    object.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      // Clone materials so the hover highlight lights up only this part:
      // the raw model shares materials between parts.
      o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
      for (const m of [].concat(o.material)) {
        if (m.emissive) m.userData.baseEmissive = m.emissive.clone();
      }
      o.userData.partId = def.id;
      meshes.push(o);
    });
    parts.push({
      ...def,
      object,
      meshes,
      rest: object.position.clone(),
      offset: new THREE.Vector3(...def.explode).divideScalar(scale),
      baseRotation: object.rotation.clone(),
      progress: 0,
    });
  }

  // Any PART_ object missing from the map still renders; just warn so the map
  // can be updated after re-running the inspector.
  for (const name of byName.keys()) {
    if (!partMap.some((d) => d.id === name)) console.warn(`[parts] model has unmapped part "${name}"`);
  }
  return parts;
}

// Ease that settles parts gently into place.
const ease = (t) => 1 - Math.pow(1 - t, 3);

// Applies a 0..1 explode value to every part, staggered by each part's delay.
// The last 35% of the range is given to each part's own travel, so early parts
// lead and late parts follow, which reads as "unbolting" in sequence.
export function applyExplode(parts, explode) {
  const span = 0.35;
  for (const p of parts) {
    const local = THREE.MathUtils.clamp((explode - p.delay * (1 - span)) / span, 0, 1);
    p.progress = local;
    const k = ease(local);
    p.object.position.copy(p.rest).addScaledVector(p.offset, k);
  }
}

// Places the model on the ground (y = 0) and centres it on x/z.
export function groundAndCenter(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= box.min.y;
  return box;
}

// World-space position of a part (the label anchor and camera focus).
const tmp = new THREE.Vector3();
export function partWorldPosition(part, target = tmp) {
  return part.object.getWorldPosition(target);
}
