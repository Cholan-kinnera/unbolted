import * as THREE from 'three';

// Mobile/low-power profile: no shadows, lower pixel ratio, lighter timeline.
export const isMobile =
  window.matchMedia('(max-width: 767px)').matches || window.matchMedia('(pointer: coarse)').matches;

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isMobile || window.devicePixelRatio < 2,
    alpha: true, // transparent so the CSS gradient and giant word show behind the model
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = !isMobile;
  renderer.shadowMap.type = THREE.PCFShadowMap; // soft (filtered) in current three; PCFSoft was removed

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(isMobile ? 42 : 32, window.innerWidth / window.innerHeight, 0.05, 50);

  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  window.addEventListener('resize', onResize);

  // Frees GPU memory for everything in the scene (used on page hide/unload).
  const dispose = () => {
    window.removeEventListener('resize', onResize);
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) {
        for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
        m.dispose();
      }
    });
    renderer.dispose();
  };

  return { renderer, scene, camera, dispose };
}
