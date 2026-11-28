#!/usr/bin/env bash
# Renders the card/marketing images with Blender and converts them to WebP.
#   ./scripts/render-cards.sh            all shots
#   ./scripts/render-cards.sh engine     one or more named shots
# Needs Blender and ImageMagick (magick) on PATH. Each image is written to
# public/images as soon as it is rendered, so a stopped run keeps its work.
set -euo pipefail
cd "$(dirname "$0")/.."
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p public/images

convert_one() {
  local png=$1 name
  name=$(basename "$png" .png)
  if [ "$name" = "og" ]; then
    # social preview: opaque JPEG on the site background colour
    magick "$png" -background '#0b0b0c' -alpha remove -quality 86 public/images/og.jpg
  else
    magick "$png" -quality 84 -define webp:alpha-quality=90 "public/images/$name.webp"
  fi
  echo "WROTE $name"
}

blender -b -P scripts/blender/render_cards.py -- "$TMP" "$@" |
  while IFS= read -r line; do
    if [[ $line == RENDERED\ * ]]; then convert_one "${line#RENDERED }"; fi
  done
ls -la public/images
