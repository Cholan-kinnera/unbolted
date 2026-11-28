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
const TAIL_AIM = new THREE.Vector3(2.4, 0.2, 0.048);
// Each lamp is a spot light just outside its lens, aimed where the lens
// faces: light leaves the lamp outwards (with a wide, soft cone) and falls
// off with the inverse square law, so it washes the road and the nearby
// bodywork, not the far side of the bike.
const BLINKERS = [
  { at: new THREE.Vector3(-0.64, 0.845, 0.385), aim: new THREE.Vector3(-1.6, 0.5, 0.75), part: 'cockpit' },
  { at: new THREE.Vector3(-0.64, 0.845, -0.285), aim: new THREE.Vector3(-1.6, 0.5, -0.65), part: 'cockpit' },
  { at: new THREE.Vector3(0.875, 0.715, 0.2), aim: new THREE.Vector3(1.9, 0.35, 0.55), part: 'tail' },
  { at: new THREE.Vector3(0.875, 0.715, -0.11), aim: new THREE.Vector3(1.9, 0.35, -0.45), part: 'tail' },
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

export function createNightRig(root, parts, { shadows = true } = {}) {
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
  const lamp = (color, range, angle, partId, at, aim, shadowSize = 0) => {
    const l = new THREE.SpotLight(color, 0, range, angle, 1, 2);
    mount(l, partId, at);
    l.target = mount(new THREE.Object3D(), partId, aim);
    if (shadows && shadowSize) {
      // real-time shadows: the front wheel and fender block the headlight,
      // the plate hanger blocks the tail light
      l.castShadow = true;
      l.shadow.mapSize.set(shadowSize, shadowSize);
      l.shadow.camera.near = 0.03;
      l.shadow.bias = -0.0004;
      l.shadow.normalBias = 0.015;
      l.shadow.radius = 4;
    }
    return l;
  };
  const spot = lamp(0xdbe6ff, 7, 0.42, 'front_fairing', HEAD, HEAD_AIM, 1024);
  spot.penumbra = 0.65;
  spot.decay = 1.6;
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

  const tail = lamp(0xff2a1a, 2.2, 0.95, 'tail', TAIL.clone().add(new THREE.Vector3(0.03, 0, 0)), TAIL_AIM, 512);
  const blinkers = BLINKERS.map((b) => Object.assign(lamp(0xff7a10, 1.3, 1.05, b.part, b.at, b.aim), { side: b.at.z > 0 ? 'left' : 'right' }));
  // high beam: aim the spot further up the road and stretch the beam
  const aimLow = spot.target.position.clone();
  const aimHigh = aimLow.clone().add(new THREE.Vector3(0, 0.55, 0));
  const beamLow = beam.quaternion.clone();
  const beamHigh = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, -1, 0),
    HEAD_AIM.clone().add(new THREE.Vector3(0, 0.33, 0)).sub(HEAD).normalize()
  );
  const lamps = { head: [], tail: [] };
  root.traverse((o) => {
    if (!o.isMesh) return;
    // lamp glass and LEDs must not shadow their own light
    if ([].concat(o.material).some((m) => /^UB_(Head|Tail|Blinker|Plate)/.test(m.name))) o.castShadow = false;
    for (const m of [].concat(o.material)) {
      if (m.name === 'UB_HeadLED' || m.name === 'UB_HeadLens') lamps.head.push(m);
      if (m.name === 'UB_TailLED' || m.name === 'UB_TailLens') lamps.tail.push(m);
    }
  });
  const base = new Map([...lamps.head, ...lamps.tail].map((m) => [m, m.emissiveIntensity]));
  for (const m of lamps.head) if (m.name === 'UB_HeadLens') m.emissive.setRGB(0.72, 0.84, 1.0);
  // a bright red pushed through the tone mapper turns peach; keep the lens a
  // saturated LED red at night and let bloom do the glow
  const tailDay = new Map(lamps.tail.map((m) => [m, m.emissive.clone()]));
  const TAIL_RED = new THREE.Color(1, 0.025, 0.012);

  let blinkLit = false;
  let blinkSide = 'both';
  let high = 0; // 0 low beam .. 1 high beam (eased)
  let highTarget = 0;
  return {
    setBlink(lit, side = 'both') { blinkLit = lit; blinkSide = side; },
    setHighBeam(on) { highTarget = on ? 1 : 0; },
    // n: night amount (0..1). head / tail: lamp power, 0..1+ (default: follow
    // n, as in the studio's night mode; Road mode drives them from the
    // switchgear so they work at dusk too)
    update(n, { head = n, tail: tailPower = n } = {}) {
      high += (highTarget - high) * 0.12;
      spot.target.position.lerpVectors(aimLow, aimHigh, high);
      beam.quaternion.slerpQuaternions(beamLow, beamHigh, high);
      beam.scale.setScalar(1 + high * 0.35);
      const hb = 1 + high * 0.6;
      spot.intensity = head * 14 * hb;
      // the beam shows as a volume only in the dark
      beam.material.uniforms.uOpacity.value = head * 0.22 * (0.25 + 0.75 * n) * hb;
      beam.visible = head > 0.001;
      tail.intensity = tailPower * 0.6;
      for (const l of blinkers) l.intensity = blinkLit && (blinkSide === 'both' || blinkSide === l.side) ? 0.25 + n * 0.9 : 0;
      // LEDs: brighter at night so the bloom catches them
      for (const m of lamps.head) m.emissiveIntensity = (m.name === 'UB_HeadLens' ? 0 : base.get(m)) + head * (m.name === 'UB_HeadLens' ? 1.2 : 2.5);
      const t = Math.min(1, tailPower);
      for (const m of lamps.tail) {
        m.emissive.copy(tailDay.get(m)).lerp(TAIL_RED, t);
        m.emissiveIntensity = THREE.MathUtils.lerp(base.get(m), 3.2, t);
        m.toneMapped = t < 0.5;
      }
    },
  };
}
