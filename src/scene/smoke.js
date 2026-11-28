import * as THREE from 'three';

// Exhaust smoke for Road mode: one draw call of soft, camera-facing points.
// A fixed pool of particles is recycled; each one leaves the silencer, drifts
// back and up, grows and fades. puff() adds a burst (start-up, a hard blip);
// setRate() sets the steady trickle at idle.

function softTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The silencer's outlet in the bike root's space: the centre of the
// rear-most vertices of the exhaust part.
export function findExhaustExit(root, parts) {
  const ex = parts.find((p) => p.id === 'exhaust');
  if (!ex) return new THREE.Vector3(0.78, 0.55, -0.19);
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const v = new THREE.Vector3();
  let maxX = -Infinity;
  const pts = [];
  ex.object.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < p.count; i += 2) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      pts.push(v.x, v.y, v.z);
      if (v.x > maxX) maxX = v.x;
    }
  });
  const out = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < pts.length; i += 3) {
    if (pts[i] > maxX - 0.025) { out.x += pts[i]; out.y += pts[i + 1]; out.z += pts[i + 2]; n++; }
  }
  return n ? out.divideScalar(n) : new THREE.Vector3(0.78, 0.55, -0.19);
}

export function createSmoke({ count = 60, reduced = false } = {}) {
  const pos = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const alpha = new Float32Array(count);
  const vel = new Float32Array(count * 3);
  const age = new Float32Array(count).fill(1);
  const life = new Float32Array(count).fill(1);
  const peak = new Float32Array(count);
  const grow = new Float32Array(count);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: softTexture() },
      uColor: { value: new THREE.Color(0.4, 0.39, 0.39) },
      uScale: { value: 400 },
    },
    vertexShader: /* glsl */ `
      attribute float size;
      attribute float alpha;
      uniform float uScale;
      varying float vAlpha;
      void main() {
        vAlpha = alpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;

  let next = 0;
  let rate = 0; // particles a second
  let carry = 0;
  const origin = new THREE.Vector3();
  const dir = new THREE.Vector3(1, 0.25, 0); // back and slightly up
  const amount = reduced ? 0.5 : 1;

  function emit(strength) {
    const i = next;
    next = (next + 1) % count;
    pos[i * 3] = origin.x; pos[i * 3 + 1] = origin.y; pos[i * 3 + 2] = origin.z;
    const sp = 0.35 + Math.random() * 0.5 + strength * 0.6;
    vel[i * 3] = dir.x * sp + (Math.random() - 0.5) * 0.12;
    vel[i * 3 + 1] = dir.y * sp + Math.random() * 0.1;
    vel[i * 3 + 2] = dir.z * sp + (Math.random() - 0.5) * 0.14;
    age[i] = 0;
    life[i] = 1.4 + Math.random() * 1.2 + strength * 0.8;
    peak[i] = (0.07 + strength * 0.18) * amount * (0.7 + Math.random() * 0.5);
    grow[i] = 0.35 + strength * 0.5 + Math.random() * 0.2;
  }

  return {
    points,
    // where the smoke leaves (world space) and which way (world space)
    setOrigin(p, d) { origin.copy(p); if (d) dir.copy(d); },
    setRate(r) { rate = r * amount; },
    puff(strength = 1) {
      const n = Math.round((reduced ? 4 : 9) * strength);
      for (let k = 0; k < n; k++) emit(Math.min(1, strength));
    },
    setNight(n) { mat.uniforms.uColor.value.setRGB(0.4 - 0.3 * n, 0.39 - 0.32 * n, 0.39 - 0.31 * n); },
    setViewport(h, fov) { mat.uniforms.uScale.value = h / (2 * Math.tan((fov * Math.PI) / 360)); },
    update(dt) {
      carry += rate * dt;
      while (carry >= 1) { emit(0); carry -= 1; }
      let alive = false;
      for (let i = 0; i < count; i++) {
        if (age[i] >= life[i]) { alpha[i] = 0; continue; }
        alive = true;
        age[i] += dt;
        const t = age[i] / life[i];
        // drag, and warm exhaust rising
        const drag = Math.exp(-1.6 * dt);
        vel[i * 3] *= drag; vel[i * 3 + 2] *= drag;
        vel[i * 3 + 1] = vel[i * 3 + 1] * drag + 0.16 * dt;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        size[i] = 0.05 + grow[i] * Math.sqrt(t);
        alpha[i] = peak[i] * Math.min(1, t * 10) * (1 - t) * (1 - t);
      }
      points.visible = alive;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.size.needsUpdate = true;
      geo.attributes.alpha.needsUpdate = true;
    },
  };
}
