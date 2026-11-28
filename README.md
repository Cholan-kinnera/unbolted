<div align="center">

# Unbolted H1

**A cinematic, scroll-driven 3D launch site for a supercharged hyperbike.**

[Live site](https://unbolted.vercel.app) · [360° Showroom](https://unbolted.vercel.app/showroom) · [Night mode](https://unbolted.vercel.app/showroom?mode=night) · [Documentation](docs/)

![Unbolted H1](public/images/og.jpg)

</div>

---

## Overview

Unbolted H1 is a product launch experience for a hyperbike and its matching
MX-1 helmet. As the visitor scrolls, the bike comes apart into its 14 major
components, the camera flies through the powertrain, front end and chassis,
and the bike reassembles before the helmet is broken down layer by layer. A
dedicated 360° showroom lets visitors walk around the bike, try every
finish, take it apart and switch the studio to night.

Every model, material, light and photograph on the site is produced by the
project's own pipeline, from raw meshes to compressed web assets and
rendered product images.

## Highlights

**Scroll story** (`/`)
- Letterboxed hero with a live 3D model and cursor parallax
- Exploded view with labelled parts that unbolt in sequence
- Camera fly-through of the engine, front fork and rear wheel
- Helmet breakdown: shell, peak, vents and padding
- Edition picker with studio renders, performance figures, horizontal
  feature cards and a register-interest form

**360° Showroom** (`/showroom`)
- Orbit, zoom and auto-rotate on a lit podium
- Four live paint finishes with a two-tone livery and pinstripe
- Animated Unbolt, feature hotspots, specifications panel, fullscreen
- Working hazard lights, with the click of the indicator relay
- **Night mode:** studio lights down, a real headlight beam with shadows,
  tail light and blinkers that light only what they face, and bloom
- **Road mode** (`?scene=road`): the bike on its side stand at the kerb of
  a city street, under a street lamp, with handlebar switchgear (start/stop, a hold-to-twist
  throttle, low/high beam, left/right indicators, hazards), a tachometer,
  a live engine that revs to an 11,500 rpm limiter, and exhaust smoke

**Sound design**
- Synthesised live in the browser, apart from one recording: a real
  Ninja H2 cold start for Road mode
- A soft studio pad, air sweeps as the bike and helmet unbolt, and an
  inline-four rev that pans away as the bike rides off
- In Road mode, the recorded cold start (starter, catch, idle) hands over to
  a live engine on the audio thread as you open the throttle: the supercharger whistle, the
  limiter's stutter and pops, and a chirp when the throttle snaps shut;
  the street around it stays almost silent, so the engine leads
- Night ambience of wind and crickets, and a mute toggle in the navigation
  that is remembered per visitor

**Engineering**
- About 60 fps on desktop, with a lighter mobile profile
- Under 2 MB of 3D data for both models together
- No third-party requests and a strict Content Security Policy
- Deterministic scroll animation: every frame is a pure function of scroll

## Technology

| Layer | Choice |
|---|---|
| Rendering | [three.js](https://threejs.org) (WebGL), custom shader extensions, `UnrealBloomPass` |
| Audio | Web Audio API, synthesised in real time |
| Motion | [GSAP](https://gsap.com) with ScrollTrigger, [Lenis](https://lenis.darkroom.engineering) smooth scroll |
| Build | [Vite](https://vite.dev), vanilla JavaScript modules |
| 3D pipeline | [Blender](https://www.blender.org) (headless Python), [gltf-transform](https://gltf-transform.dev), Draco, WebP |
| Product images | Blender Cycles, ImageMagick |
| Hosting | [Vercel](https://vercel.com) |

## How the 3D is made

The source meshes are split by material rather than by part, so the
pipeline rebuilds them into separate, animatable components before they
reach the browser.

```mermaid
flowchart LR
  A[Raw models] -->|Blender: group, split,<br/>debrand, model brakes,<br/>split lamp materials| B[Part-separated GLBs]
  B -->|gltf-transform: simplify,<br/>WebP, Draco| C[Web models<br/>~0.8 MB + ~0.9 MB]
  B -->|Blender Cycles| D[Product images]
  C -->|three.js| E[Live site]
```

1. **Group and split.** Meshes are assigned to parts by name, and merged
   meshes are separated into loose pieces and classified by position.
2. **Pivot.** Each part's origin moves to its centre, so wheels spin on
   their axle and labels anchor correctly.
3. **Rebrand.** The source maker's lettering and emblems are deleted from
   the geometry and painted out of the textures. An Unbolted wordmark is
   projected onto the surface as a real decal.
4. **Detail.** Drilled twin brake rotors and a 42-tooth sprocket are
   modelled from 2D profiles. Glass and lamps are split into a smoked
   screen, clear lenses, LED tail light, amber blinkers and mirrors.
5. **Compress.** Simplification, WebP textures and Draco geometry take the
   models from 37 MB to under 2 MB.
6. **Draw.** In the browser, a baked per-vertex attribute drives the
   two-tone livery shader, and one number drives the staggered explode.

The full walkthrough is in [docs/3d-pipeline.md](docs/3d-pipeline.md) and
[docs/rendering.md](docs/rendering.md).

## Getting started

Requires Node 20 or later.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build to dist/
npm run preview    # serve the build with production headers on :4173
```

The compressed models and images are committed, so the site runs without
Blender. The pipeline commands are only needed to change the models:

```bash
npm run inspect          # report every node and mesh in the raw models
npm run models           # rebuild parts (Blender) and compress them
npm run render:images    # re-render the product images (Blender + ImageMagick)
```

## Documentation

| Guide | Covers |
|---|---|
| [Architecture](docs/architecture.md) | Pages, source layout, boot sequence, design rules |
| [3D asset pipeline](docs/3d-pipeline.md) | How the raw meshes become part-separated, rebranded, compressed models |
| [Runtime rendering](docs/rendering.md) | Materials, livery shader, explode, scroll timeline, labels, showroom lighting, night mode and sound |
| [Product images](docs/product-images.md) | Blender Cycles shots, lighting looks, keeping renders and the live model in step |
| [Operations](docs/operations.md) | Environments, release checklist, Vercel configuration, security |

## Deployment

Production is hosted on Vercel at **https://unbolted.vercel.app** and
deploys automatically on every push to `main`. Branches and pull requests
get their own preview URLs. Build settings are the Vite defaults (`npm run
build`, output `dist`); headers, caching and clean URLs come from
`vercel.json`. See [docs/operations.md](docs/operations.md).

## Security

A static site with no server code, database or stored visitor data, served
with a strict Content Security Policy, HSTS, framing protection and a
locked-down Permissions-Policy. All fonts, decoders and assets are
self-hosted. Details in [docs/operations.md](docs/operations.md#security).

## Credits

Third-party 3D models are credited on the site's
[credits page](https://unbolted.vercel.app/credits) and in `LICENSE`. The
motorcycle model is used under CC BY 4.0, which requires that credit to stay
visible.

## Licence

Proprietary. Copyright © 2026 Cholan Abhaynadh Kinnera. All rights
reserved. The code, design, renders and brand are not open source; no
permission is granted to copy, modify, distribute or use them without
written consent. See [`LICENSE`](LICENSE).

---

<sub>Unbolted H1 and MX-1 are fictional concept products, made as a design
showcase. Unbolted is not a real company: specifications and prices are
illustrative, nothing is for sale, and the project is not affiliated with
any manufacturer.</sub>
