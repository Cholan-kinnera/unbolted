# Product images

Every image on the site is rendered from the project's own models in
Blender Cycles. There are no third-party photos.

```bash
./scripts/render-cards.sh                    # every shot
./scripts/render-cards.sh profile-red engine # named shots only
```

Requires Blender and ImageMagick. Each image is converted to WebP and written
to `public/images/` as soon as it renders, so a stopped run keeps finished
images. The `og` shot becomes `og.jpg` (opaque, on the site's background
colour) for link previews.

## Shots

Defined in `SHOTS` in `scripts/blender/render_cards.py`:

| Shot | What |
|---|---|
| `engine`, `frame`, `front`, `rear`, `fairing`, `helmet` | feature close-ups, framed on named `PART_<id>` objects |
| `profile-black`, `profile-red`, `profile-pearl`, `profile-blue` | right-side profile in each finish (edition picker) |
| `cinematic` | dark, low wide shot |
| `og` | 1200 × 630 social preview |

## Looks

- **studio:** a dark studio with a large overhead softbox, two side strips
  for long highlights on the paint, and a soft front fill. Used on light
  panels on the page.
- **cinematic:** low-key, with a rim light.

Both render at 128 samples with denoising, using the **AgX – Punchy** view
transform so rubber and black paint stay deep black.

## Keeping photos and the live model in step

`EDITIONS` and `MATERIAL_FIXES` in the render script mirror
`src/config/finish.js`. The livery is rebuilt in shader nodes from the same
plane (Geometry Position → dot product → Map Range smoothstep → Mix). When a
finish changes, change it in **both** files and re-render.

One deliberate difference: tyre rubber is darker in the renders than on the
web, because the studio softboxes are far brighter than the browser's
environment light.
