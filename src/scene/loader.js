import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

// One Draco decoder shared by every loader. three's DRACOLoader resolves its
// WASM decoder with `new URL(..., import.meta.url)`, so Vite bundles it as a
// hashed asset: self-hosted and long-cached with no extra setup.
const draco = new DRACOLoader();
draco.preload();

export function createLoader(manager) {
  const loader = new GLTFLoader(manager);
  loader.setDRACOLoader(draco);
  return loader;
}

// The preload manager drives the progress bar. The helmet uses its own
// loader without a manager so lazy-loading it never touches the bar.
export function createPreloadManager(onProgress) {
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_url, loaded, total) => onProgress(loaded / total);
  return manager;
}

// GLTFLoader only reports per-file progress through onProgress(event), so
// wrap it in a promise that also streams bytes to a callback.
export function loadGLB(loader, url, onBytes) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      resolve,
      (e) => {
        if (onBytes && e.total) onBytes(e.loaded / e.total);
      },
      reject
    );
  });
}
