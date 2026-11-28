# Architecture

## Pages

| Route | Entry | Purpose |
|---|---|---|
| `/` | `index.html` → `src/main.js` | Scroll story: hero, teardown, detail fly-through, reassembly, helmet, editions, performance, feature cards, showroom teaser, reserve form, footer |
| `/showroom` | `showroom.html` → `src/showroom.js` | 360° showroom: orbit, finishes, Unbolt, hotspots, specs, hazards, night mode, fullscreen |
| `/credits` | `public/credits.html` | Third-party credits (required by the bike model's licence) |

Both HTML pages are Vite entry points (`vite.config.js`). `/credits` is a
static file.

## Source layout

```
index.html, showroom.html   page markup
public/
  critical.css              first-paint styles (dark page and loader before JS)
  credits.html, credits.css
  models/                   compressed GLBs (committed)
  images/                   rendered product images (committed)
  brand/                    favicon and touch icon
src/
  main.js                   scroll page: boot, loading, per-frame update
  showroom.js               showroom page
  scene/
    renderer.js             renderer, camera, resize, dispose
    environment.js          environment map, key and rim lights, shadow ground
    loader.js               GLTF + Draco loaders, progress
    parts.js                PART_<id> discovery, explode maths, grounding
    picking.js              hover raycast and highlight
    nightRig.js             night-mode lights, beam and shadows
  animations/
    state.js                the numbers the timeline tweens
    timeline.js             master scroll timeline
    hero / explode / detail / reassemble / helmet / parallax / captions
    story.js                section reveals, count-ups, edition picker,
                            marquee, horizontal cards, reserve form
  audio/
    sound.js                synthesised sound effects, ambience, mute
  config/
    parts.js                part map: labels, specs, explode offsets, stops
    finish.js               editions, material fixes, livery, lamps
  ui/
    preloader.js, labels.js, cursor.js, select.js, el.js, fonts.js
    sections.css, showroom.css
scripts/
  inspect-glb.mjs           model report
  blender/build_parts.py    raw model → part-separated model
  blender/helmet_debrand.py texture logo removal
  blender/render_cards.py   product renders
  optimize.sh               web compression
  render-cards.sh           render + WebP conversion
models-src/                 raw and intermediate models (raw is git-ignored)
```

## Boot sequence (scroll page)

1. `critical.css` paints the dark page and loader immediately. The bike GLB
   starts downloading from a `<link rel="preload">` in parallel with the
   JavaScript.
2. `main.js` creates the renderer, environment and preloader.
3. The bike loads, gets parts, material fixes, livery and lamps, and is
   grounded.
4. Shaders compile and textures upload (`compileAsync`).
5. The timeline is built and sized to the page. Fonts finish loading.
6. The preloader fades out and the hero intro plays. The helmet loads when
   the detail section comes into view.

## Design rules

- **State, not side effects.** Animations change numbers. One loop turns
  numbers into the scene.
- **One source of truth per value.** Part data in `parts.js`, paint in
  `finish.js`, section lengths in `timeline.js`.
- **No HTML strings.** Dynamic DOM is built with `src/ui/el.js`, which only
  ever sets text, so content is never parsed as HTML.
- **No third-party requests.** Fonts (`@fontsource`), the Draco decoder and
  all assets are served from the site.
