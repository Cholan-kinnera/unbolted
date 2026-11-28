# Unbolted H1

A cinematic, scroll-driven launch site for the **Unbolted H1**, a fictional supercharged hyperbike, and its matching **MX-1** helmet.

**Live:** [unbolted.vercel.app](https://unbolted.vercel.app) · [360° showroom](https://unbolted.vercel.app/showroom) · [night mode](https://unbolted.vercel.app/showroom?mode=night)

It has two pages:

- **`/` The launch story.**
  - A letterboxed hero with a live 3D model.
  - The bike comes apart into 14 labelled parts as you scroll.
  - The camera flies through the powertrain, front end and chassis, then the bike reassembles and rides off. The helmet then breaks down into its layers.
  - After that come a colour picker of studio renders, performance figures, a row of feature cards that slides sideways as you scroll, a showroom teaser, a register-interest form and the footer.
- **`/showroom` The 360° showroom.**
  - The bike or helmet on a lit platform. Drag to rotate (it spins on its own when idle) and scroll to zoom.
  - Live paint finishes, an animated "Unbolt" (exploded view), hotspots that fly the camera to each feature, a specs panel and fullscreen.
  - **Night mode** (`?mode=night`): the studio lights go down, the headlight throws a real beam across the floor, and the tail light and blinkers glow with bloom (`src/scene/nightRig.js`).

**Stack:** Vite and vanilla JS, Three.js, GSAP with ScrollTrigger, and Lenis. The images are rendered in Blender from the same models.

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
index.html               launch page: captions, labels layer, scroll spacers, editions, performance,
                         feature cards, showroom teaser, reserve form, footer
showroom.html            360° showroom page
src/showroom.js          showroom: orbit controls, podium, editions, unbolt, hotspots, specs
src/main.js              boot: Lenis + GSAP sync, loading, per-frame update
src/scene/               renderer (DPR cap, resize, dispose), environment, loaders,
                         parts (explode maths), picking (hover highlight)
src/animations/          state.js (numbers the timeline tweens), timeline.js (master),
                         hero / explode / detail / reassemble / helmet / parallax,
                         story.js (glows, split-text reveals, count-ups, edition picker, marquee,
                         pinned horizontal cards, reserve form)
src/ui/                  labels (3D-to-screen), preloader, sections.css
src/config/parts.js      part map: labels, specs, explode vectors, detail camera stops
src/config/finish.js     paint editions (colours, prices) and fixes for the model's materials
scripts/inspect-glb.mjs  logs every node/mesh name, triangle count and centre in a GLB
scripts/blender/build_parts.py   groups raw meshes into PART_<id> objects
scripts/optimize.sh      simplify + WebP + Draco with gltf-transform
scripts/render-cards.sh  renders the card images + og.jpg in Blender (render_cards.py) to public/images/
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
- **Post-processing is off by default.** The canvas is transparent so the CSS background and the giant word show behind the model. Bloom runs only in the showroom's Night mode, where the background is dark anyway; the composer is created the first time Night is switched on. Desktop holds about 60 fps through the whole scroll.
- **`prefers-reduced-motion`** turns off Lenis smoothing.

## Deploying to Vercel (free)

The site is live at https://unbolted.vercel.app and redeploys on every push to `main`. To set it up again from scratch:

1. Push the repo to GitHub.
2. In Vercel, choose **Add New → Project** and import the repo. Vercel detects Vite automatically:
   - Build command: `npm run build`
   - Output directory: `dist`
3. Deploy. `vercel.json` turns on clean URLs (`/showroom`) and sets long-lived cache headers for `/models` and `/images`. The Draco decoder is bundled into `/assets` by Vite and cached there.

Or deploy from the command line: `npx vercel` (preview) or `npx vercel --prod`.

## Product images

Every image on the page is rendered from the project's own models, so there are no third-party photos.
- **To render everything:** run `./scripts/render-cards.sh`, which uses Blender Cycles. Pass shot names to render only those, for example `./scripts/render-cards.sh profile-red engine`. ImageMagick then writes `public/images/*.webp` and `og.jpg`.
- **Shots** are listed in `SHOTS` in `scripts/blender/render_cards.py`:
  - feature close-ups framed on named parts
  - right-side profiles in each paint finish
  - a dark cinematic wide shot
  - the social preview image
- **There are two lighting looks.** `studio` is a dark studio with large softboxes, shown on light panels on the page. `cinematic` is low-key with a rim light.
- **Paint and material fixes:** `EDITIONS` and `MATERIAL_FIXES` in that script mirror `src/config/finish.js`. The source model marked its tyres and black plastics as perfect mirrors, which turned them white under studio light, and these fixes correct that. When you change a finish, change it in both files and re-render.
- **Livery:** each edition is two-tone. The upper paint fades into a darker lower colour under a pinstripe that rises towards the tail (`LIVERY_PLANE` in `finish.js`, `LIVERY` in the render script). The web page bakes the split per vertex at load, so the paint stays on the panels when the bike comes apart.
- **Lights and glass** (`build_parts.py`, LIGHTS): smoked windscreen, clear headlight lens over a chrome reflector, LED tail light, mirror glass, chrome exhaust, and amber blinkers. The showroom's Hazards button flashes the blinkers (`setBlinkers`).
- **Brakes and sprocket:** the source model had flat placeholder discs. `build_parts.py` (BRAKES) replaces them with drilled twin front rotors and a toothed rear sprocket, so a model rebuild keeps them. The tyre rubber is darker in the renders than on the web because the studio softboxes are much brighter.

## The register-interest form

The form only validates its fields and shows a thank-you message. Nothing is sent or stored, and the page says so. To collect real sign-ups, POST the form data to a form backend in `setupReserveForm()` (`src/animations/story.js`).

## Security

The site is static (no server code, no database, no logins), so there is
nothing on the server for a visitor to break into. What is in place:

- **Security headers** on every response (`vercel.json`): a strict Content
  Security Policy (scripts, styles, fonts and models only from the site
  itself; no inline scripts; no plugins), HSTS, `X-Frame-Options: DENY` and
  `frame-ancestors 'none'` (the site can't be embedded by another site),
  `nosniff`, a tight Referrer-Policy and a Permissions-Policy that turns off
  camera, microphone, location and payment APIs.
- `npm run preview` serves the same headers, so check `npm run build &&
  npm run preview` before deploying: a CSP violation shows in the console.
- **No third-party requests**: fonts are self-hosted (`@fontsource`), the
  Draco decoder is bundled. Nothing about visitors goes to a CDN.
- **No HTML injection**: text is put into the page as text (`src/ui/el.js`),
  never parsed as HTML.
- No source maps in production, and the debug handles
  (`window.__unbolted`, `window.__showroom`) exist only in `npm run dev`.
- `npm audit` is clean (a transitive `glob` in the model CLI is pinned to a
  fixed version through `overrides` in `package.json`).

Anyone can read the JavaScript a browser downloads; that is how every website
works. What stops other people *changing* your site is access control on the
places it is published from:

- GitHub: Settings → Branches → add a rule for `main` (require a pull request,
  block force pushes), and turn on two-factor authentication on the account.
- Vercel: two-factor authentication, and only you on the project team.
- Don't commit secrets: `.env*` and `*.pem` are git-ignored.

## Credits and licences

- **Third-party 3D models** are credited on the site's `/credits` page (`public/credits.html`, linked from the footer) and listed in `LICENSE`. The motorcycle model is used under CC BY 4.0, which requires a visible credit, so keep that page and its footer link.
- **Trademarks:** the model licences don't cover trademarks, so the build removes the original makers' branding and replaces it with Unbolted's:
  - **Bike** (`scripts/blender/build_parts.py`): the raised tank and tail lettering and the nose emblem are deleted (`BADGE_RULES`). Only a small Unbolted wordmark is projected onto the tail (`DECALS`; the texture is in `models-src/decals/`); the tank and nose stay clean.
  - **Helmet** (`scripts/blender/helmet_debrand.py`): the logo and certification sticker are painted out of the textures, and a small wordmark goes on the back of the shell.
  - **To rebuild after changing these:** run `npm run models:parts`, then `./scripts/optimize.sh`, then `./scripts/render-cards.sh`.
- **Brand mark:** the wordmark set in Instrument Serif with a green full stop ("Unbolted."). The favicon and touch icon in `public/brand/` are the "U." monogram.

The social preview (`og:image`, `og:url`, `canonical`) points at `https://unbolted.vercel.app`. If the site moves to another domain, update those tags in `index.html` and `showroom.html`.

## Licence

Proprietary. Copyright (c) 2026 Cholan Abhaynadh Kinnera. All rights reserved.
The code, design, renders and brand are not open source: no permission is
granted to copy, modify, distribute or use them without written consent (see
`LICENSE`). Third-party 3D models stay under their own licences, listed above.

---

*Unbolted H1 and MX-1 are fictional concept products, made as a design showcase. Unbolted is not a real company: the specifications and prices are illustrative, nothing is for sale, and the project isn't affiliated with any manufacturer.*
