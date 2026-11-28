#!/usr/bin/env bash
# Compress the part-grouped GLBs for the web.
#   weld + simplify (meshoptimizer) -> fewer triangles, same silhouette
#   webp textures capped at 1024px
#   draco geometry compression (decoded in the browser by DRACOLoader)
# Input: models-src/parts/*.glb (from scripts/blender/build_parts.py)
# Output: public/models/h2.glb, public/models/helmet.glb
set -euo pipefail
cd "$(dirname "$0")/.."
GT="npx --no-install gltf-transform"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

opt() { # in out simplify-ratio simplify-error
  $GT weld "$1" "$TMP/a.glb"
  $GT simplify "$TMP/a.glb" "$TMP/b.glb" --ratio "$3" --error "$4"
  $GT dedup "$TMP/b.glb" "$TMP/c.glb"
  $GT prune "$TMP/c.glb" "$TMP/d.glb"
  $GT resize "$TMP/d.glb" "$TMP/e.glb" --width 1024 --height 1024
  $GT webp "$TMP/e.glb" "$TMP/f.glb" --quality 82
  $GT draco "$TMP/f.glb" "$2" --method edgebreaker
  ls -la "$2"
}

# ./scripts/optimize.sh [bike|helmet]  (default: both)
WHICH="${1:-all}"
[[ $WHICH == all || $WHICH == bike ]] && opt models-src/parts/h2.glb public/models/h2.glb 0.8 0.0002
[[ $WHICH == all || $WHICH == helmet ]] && opt models-src/parts/helmet.glb public/models/helmet.glb 0.12 0.001
true
