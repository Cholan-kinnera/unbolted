# Unbolted

A scroll-driven 3D teardown of a Kawasaki Ninja H2, followed by a motocross helmet. As you scroll, the bike comes apart into 14 labelled parts. The camera then flies through the engine, the front end and the rear drive, the bike goes back together and rides off, and the helmet breaks down into its own layers.

**Stack:** Vite and vanilla JS, Three.js, GSAP with ScrollTrigger, and Lenis.

> An unofficial fan and portfolio project, not affiliated with Kawasaki. The 3D models come from Sketchfab and are used for a non-commercial demo.

## Setup

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build into dist/
npm run preview    # serve dist/ locally
```

The compressed models in `public/models/` are committed, so the site runs without rebuilding them.

## Project layout

```
index.html               captions, labels layer, scroll spacers, footer
src/main.js              boot: Lenis + GSAP sync, loading, per-frame update
src/scene/               renderer (DPR cap, resize, dispose), environment, loaders,
                         parts (explode maths), picking (hover highlight)
src/animations/          state.js (numbers the timeline tweens), timeline.js (master),
                         hero / explode / detail / reassemble / helmet / parallax
src/ui/                  labels (3D-to-screen), preloader, sections.css
src/config/parts.js      part map: labels, specs, explode vectors, detail camera stops
scripts/inspect-glb.mjs  logs every node/mesh name, triangle count and centre in a GLB
scripts/blender/build_parts.py   groups raw meshes into PART_<id> objects
scripts/optimize.sh      simplify + WebP + Draco with gltf-transform
```

### How the scroll works

- **The canvas stays fixed.** Sections don't use ScrollTrigger pinning. Instead, one master timeline is scrubbed by the whole page.
- **Timing follows scroll distance.** Section lengths are defined in `src/animations/timeline.js` in screen heights. The empty spacer `<div>`s get exactly those heights, and the timeline uses the same numbers as its time axis. So *1 unit of timeline = 1 screen of scrolling*.
- **The timeline only tweens plain numbers** in `src/animations/state.js`: camera orbit, explode amount, wheel spin, and the helmet's entry and explode. The render loop turns those numbers into three.js transforms every frame. Because of that, scrubbing backwards is always exact.
- **Explode stagger is calculated per part** in `applyExplode()` (`src/scene/parts.js`), from a single `explode` value and each part's `delay`.

## Mapping part names (using your own models)

The raw Sketchfab exports have generic names (`Object_8`, `pPlane27`), and the bike's meshes are split by **material**, not by part. The pipeline turns them into clean `PART_<id>` objects:

1. **Put the raw files in place:** `models-src/raw/h2.glb` and `models-src/raw/helmet.glb`. This folder is git-ignored.
2. **See what's inside:** `npm run inspect`. This prints every node and mesh name with its triangle count and world-space centre.
3. **Work out which mesh is which.** Names alone usually won't tell you. Import the GLB into Blender and click through the meshes, or render each one highlighted.
4. **Edit `BIKE_GROUPS` and `HELMET_GROUPS`** in `scripts/blender/build_parts.py`.
   - Meshes that merge several parts are split into loose pieces and sorted by position. See the `classify_*` functions: the seat comes out of the engine mesh, the swingarm out of the frame mesh, and the tank, front fairing and tail out of the bodywork.
5. **Build:** `npm run models`. This needs Blender on your `PATH`. It runs the Blender grouping, then `optimize.sh`, and writes `public/models/h2.glb` and `public/models/helmet.glb`.
6. **Edit `src/config/parts.js`.** Each entry's `id` matches a `PART_<id>` object. Set its label, one-line spec, explode vector (in metres, Y up, front of the bike = −X, +Z = toward the camera) and stagger `delay`.

The console warns about any part in the map that's missing from the model, and any model part with no map entry.

### Model budget

| File | Raw | Shipped |
|---|---|---|
| h2.glb | 9.1 MB, 227k triangles | ~0.8 MB (Draco) |
| helmet.glb | 27.7 MB, 580k triangles | ~0.9 MB (simplified to 12%, WebP textures, Draco) |

The helmet is lazy-loaded when you reach the detail section. Both models have their shaders compiled and textures uploaded before they're first drawn, so loading doesn't cause a hitch mid-scroll.

## Performance and quality

- **Pixel ratio** is capped at 2, or 1.5 on mobile.
- **Lighting** comes from three.js's procedural `RoomEnvironment` (no HDRI download), one soft PCF shadow light, a rim light, and a ground plane that only shows shadows.
- **Mobile** (width under 768 px or a coarse pointer) gets no shadows, a shorter timeline, a single detail stop, and no cursor parallax or hover.
- **Post-processing (bloom, SSAO) is deliberately left out.** The canvas is transparent so the CSS background and the giant word show behind the model, and bloom doesn't composite cleanly over alpha. Desktop holds about 60 fps through the whole scroll.
- **`prefers-reduced-motion`** turns off Lenis smoothing.

## Deploying to Vercel (free)

1. Push the repo to GitHub.
2. In Vercel, choose **Add New → Project** and import the repo. Vercel detects Vite automatically:
   - Build command: `npm run build`
   - Output directory: `dist`
3. Deploy. `vercel.json` sets long-lived cache headers for `/models`. The Draco decoder is bundled into `/assets` by Vite and cached there.

Or deploy from the command line: `npx vercel` (preview) or `npx vercel --prod`.

Before going live, point the **View the source** button in the footer of `index.html` at your repo or portfolio.
