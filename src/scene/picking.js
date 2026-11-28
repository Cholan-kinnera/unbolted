import * as THREE from 'three';
import gsap from 'gsap';

// Hover highlight: raycast against the part meshes and pulse an emissive tint
// on the hovered part. Raycasting runs at most once per frame (from update()),
// not on every pointermove, which keeps it cheap on dense meshes.
export function createPicker(camera, canvas, onChange) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2(9, 9); // off-screen until the mouse moves
  let dirty = false;
  let targets = [];
  let hovered = null;
  const tint = new THREE.Color(0x37e27d);

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return; // no hover on touch
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    dirty = true;
  });
  document.addEventListener('pointerleave', () => {
    pointer.set(9, 9);
    dirty = true;
  });

  function setHighlight(part, on) {
    for (const mesh of part.meshes) {
      for (const m of [].concat(mesh.material)) {
        if (!m.emissive) continue;
        m.userData.glow ??= 0; // gsap can only tween a property that exists
        gsap.to(m.userData, {
          glow: on ? 1 : 0,
          duration: on ? 0.25 : 0.5,
          ease: 'power2.out',
          overwrite: true,
          onUpdate: () => {
            m.emissive.copy(m.userData.baseEmissive).lerp(tint, m.userData.glow * 0.16);
          },
        });
      }
    }
  }

  return {
    // parts: the currently pickable parts (bike or helmet), or [] to disable.
    setTargets(parts) {
      targets = parts;
      dirty = true;
    },
    update() {
      if (!dirty) return;
      dirty = false;
      let hit = null;
      if (targets.length) {
        raycaster.setFromCamera(pointer, camera);
        const meshes = targets.flatMap((p) => p.meshes);
        const first = raycaster.intersectObjects(meshes, false)[0];
        if (first) hit = targets.find((p) => p.id === first.object.userData.partId) || null;
      }
      if (hit === hovered) return;
      if (hovered) setHighlight(hovered, false);
      if (hit) setHighlight(hit, true);
      hovered = hit;
      canvas.style.cursor = hit ? 'pointer' : '';
      onChange?.(hit);
    },
  };
}
