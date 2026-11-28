import * as THREE from 'three';
import { el as h } from './el.js';
import { partWorldPosition } from '../scene/parts.js';

// HTML labels pinned to 3D parts. Each frame, every visible label's anchor is
// projected to screen space and written as a transform (no layout thrash).
export function createLabels(container) {
  const groups = new Map(); // key -> [{ part, el }]
  const v = new THREE.Vector3();

  function add(key, parts) {
    const items = parts
      .filter((p) => p.label && p.explode.some((v) => v !== 0)) // static parts get no label
      .map((part) => {
        const el = h('div', { class: 'label' },
          h('span', { class: 'dot' }), h('span', { class: 'line' }),
          h('span', { class: 'txt' }, h('b', {}, part.label), h('small', {}, part.spec)));
        container.appendChild(el);
        return { part, el, shown: -1, flip: null };
      });
    groups.set(key, items);
  }

  // visibility: 0..1 master fade for the group. A label shows once its part has
  // travelled most of its explode distance, so labels arrive with their parts.
  function update(key, camera, visibility, hoveredId) {
    const items = groups.get(key);
    if (!items) return;
    // The "active" part is the one currently travelling (latest to start);
    // it and the hovered part show their spec line, the rest are name chips.
    let active = null;
    for (const it of items) if (it.part.progress > 0.02 && it.part.progress < 0.999) active = it.part.id;
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const it of items) {
      const reveal = THREE.MathUtils.smoothstep(it.part.progress, 0.55, 0.95);
      const alpha = visibility * reveal;
      if (alpha < 0.01) {
        if (it.shown !== 0) {
          it.el.style.opacity = '0';
          it.shown = 0;
        }
        continue;
      }
      partWorldPosition(it.part, v).project(camera);
      if (v.z > 1) continue; // behind the camera
      const x = (v.x * 0.5 + 0.5) * w;
      const y = (-v.y * 0.5 + 0.5) * h;
      const flip = x > w * 0.5;
      if (flip !== it.flip) {
        it.el.classList.toggle('flip', flip);
        it.flip = flip;
      }
      // The dot sits on the anchor; flipped labels extend leftwards.
      const tx = flip ? x - it.el.offsetWidth : x;
      it.el.style.transform = `translate3d(${tx.toFixed(1)}px, ${(y - it.el.offsetHeight / 2).toFixed(1)}px, 0)`;
      it.el.style.opacity = alpha.toFixed(3);
      const hot = hoveredId === it.part.id;
      it.el.classList.toggle('hot', hot);
      it.el.classList.toggle('open', hot || active === it.part.id);
      it.shown = 1;
    }
  }

  function hide(key) {
    for (const it of groups.get(key) || []) {
      if (it.shown !== 0) {
        it.el.style.opacity = '0';
        it.shown = 0;
      }
    }
  }

  return { add, update, hide };
}
