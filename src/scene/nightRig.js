import * as THREE from 'three';

// Night mode lighting for the bike: a real headlight (spot light plus a soft
// volumetric beam), a red glow from the tail light and amber light from the
// blinkers. Everything exists from the start at zero intensity, so switching
// to night never recompiles shaders; update(n) fades it all in (n = 0..1).
//
// Positions are in the GLB's own units (metres, three's y-up axes: front of
// the bike is -x). The lights ride on the parts that carry the lamps, so they
// travel with them when the bike is unbolted.
const HEAD = new THREE.Vector3(-0.765, 0.655, 0.048);
const HEAD_AIM = new THREE.Vector3(-3.4, 0.05, 0.048);
const TAIL = new THREE.Vector3(0.82, 0.83, 0.048);
const BLINKERS = [
  { at: new THREE.Vector3(-0.62, 0.845, 0.375), part: 'cockpit' },
  { at: new THREE.Vector3(-0.62, 0.845, -0.275), part: 'cockpit' },
  { at: new THREE.Vector3(0.855, 0.715, 0.19), part: 'tail' },
  { at: new THREE.Vector3(0.855, 0.715, -0.10), part: 'tail' },
];

// Additive light shaft: brightest at the lamp, fading along its length and
// towards its edges (by view angle, so it reads as a soft volume).
function beamMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uColor: { value: new THREE.Color(0.75, 0.85, 1.0) } },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        vAlong = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uColor;
      varying float vAlong;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vView))), 1.6);
        float fall = pow(vAlong, 2.2); // uv.y: 1 at the lamp, 0 at the far end
        gl_FragColor = vec4(uColor * edge * fall * uOpacity, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export function createNightRig(root, parts) {
  const byId = Object.fromEntries(parts.map((p) => [p.id, p.object]));
  root.updateMatrixWorld(true);
  // attach an object to a part, placed at a point given in root space
  const mount = (obj, partId, rootPoint) => {
    const part = byId[partId] || root;
    part.add(obj);
    obj.position.copy(part.worldToLocal(root.localToWorld(rootPoint.clone())));
    return obj;
  };

  // headlight: spot light + beam cone
  const spot = new THREE.SpotLight(0xdbe6ff, 0, 7, 0.42, 0.65, 1.6);
  mount(spot, 'front_fairing', HEAD);
  const target = mount(new THREE.Object3D(), 'front_fairing', HEAD_AIM);
  spot.target = target;
  const beamLen = 2.6;
  const beamGeo = new THREE.CylinderGeometry(0.035, 0.75, beamLen, 48, 1, true);
  beamGeo.translate(0, -beamLen / 2, 0); // apex at the lamp
  const beam = new THREE.Mesh(beamGeo, beamMaterial());
  beam.renderOrder = 10;
  beam.frustumCulled = false;
  mount(beam, 'front_fairing', HEAD);
  // point the cone's -y axis along the beam
  const dir = HEAD_AIM.clone().sub(HEAD).normalize();
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);

  const tail = mount(new THREE.PointLight(0xff2a1a, 0, 1.6, 2), 'tail', TAIL);
  const blinkers = BLINKERS.map((b) => mount(new THREE.PointLight(0xff7a10, 0, 1.4, 2), b.part, b.at));

  const lamps = { head: [], tail: [] };
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (m.name === 'UB_HeadLED' || m.name === 'UB_HeadLens') lamps.head.push(m);
      if (m.name === 'UB_TailLED' || m.name === 'UB_TailLens') lamps.tail.push(m);
    }
  });
  const base = new Map([...lamps.head, ...lamps.tail].map((m) => [m, m.emissiveIntensity]));
  for (const m of lamps.head) if (m.name === 'UB_HeadLens') m.emissive.setRGB(0.72, 0.84, 1.0);

  let blinkLit = false;
  return {
    setBlink(lit) { blinkLit = lit; },
    update(n) {
      spot.intensity = n * 14;
      beam.material.uniforms.uOpacity.value = n * 0.22;
      beam.visible = n > 0.001;
      tail.intensity = n * 0.35;
      for (const l of blinkers) l.intensity = blinkLit ? 0.3 + n * 0.7 : 0;
      // LEDs: brighter at night so the bloom catches them
      for (const m of lamps.head) m.emissiveIntensity = (m.name === 'UB_HeadLens' ? 0 : base.get(m)) + n * (m.name === 'UB_HeadLens' ? 1.2 : 2.5);
      for (const m of lamps.tail) m.emissiveIntensity = base.get(m) * (1 - n * 0.35);
    },
  };
}
