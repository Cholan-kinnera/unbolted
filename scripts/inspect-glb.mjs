// Logs the node tree of each GLB: node names, mesh names, triangle counts,
// materials and world-space bounding-box centres. Use the output to fill in
// src/config/parts.js. Usage: node scripts/inspect-glb.mjs a.glb [b.glb ...]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/core';
import { statSync } from 'node:fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

function triCount(mesh) {
  let n = 0;
  for (const p of mesh.listPrimitives()) {
    const idx = p.getIndices();
    const pos = p.getAttribute('POSITION');
    n += Math.floor((idx ? idx.getCount() : pos ? pos.getCount() : 0) / 3);
  }
  return n;
}

const fmt = (v) => v.map((x) => x.toFixed(2)).join(', ');

for (const file of process.argv.slice(2)) {
  const doc = await io.read(file);
  const root = doc.getRoot();
  const mb = (statSync(file).size / 1e6).toFixed(1);
  console.log(`\n=== ${file} (${mb} MB) ===`);
  console.log(
    `nodes ${root.listNodes().length} | meshes ${root.listMeshes().length} | materials ${root.listMaterials().length} | textures ${root.listTextures().length}`
  );

  let total = 0;
  const walk = (node, depth) => {
    const mesh = node.getMesh();
    let line = `${'  '.repeat(depth)}- ${node.getName() || '(unnamed)'}`;
    if (mesh) {
      const t = triCount(mesh);
      total += t;
      const mats = [...new Set(mesh.listPrimitives().map((p) => p.getMaterial()?.getName() || '?'))];
      const b = getBounds(node);
      const c = b.min.map((m, i) => (m + b.max[i]) / 2);
      line += `  [mesh "${mesh.getName()}" ${t} tris, mat: ${mats.join('/')}, centre (${fmt(c)})]`;
    }
    console.log(line);
    for (const child of node.listChildren()) walk(child, depth + 1);
  };
  for (const scene of root.listScenes()) {
    const b = getBounds(scene);
    console.log(`scene "${scene.getName()}" bounds min (${fmt(b.min)}) max (${fmt(b.max)})`);
    for (const n of scene.listChildren()) walk(n, 0);
  }
  console.log(`total triangles: ${total}`);
  for (const t of root.listTextures()) {
    const s = t.getSize();
    console.log(`  texture "${t.getName() || t.getURI()}" ${t.getMimeType()} ${s ? s.join('x') : '?'} ${(t.getImage()?.byteLength / 1e6).toFixed(2)} MB`);
  }
}
