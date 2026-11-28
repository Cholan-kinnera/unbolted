# 3D asset pipeline

How the bike and helmet go from raw downloaded models to the compressed,
part-separated files the website loads.

```mermaid
flowchart LR
  A[models-src/raw/*.glb<br/>raw Sketchfab exports] -->|npm run inspect| B[node and mesh report]
  A -->|scripts/blender/build_parts.py<br/>Blender, headless| C[models-src/parts/*.glb<br/>PART_&lt;id&gt; objects]
  C -->|scripts/optimize.sh<br/>gltf-transform| D[public/models/*.glb<br/>Draco + WebP]
  C -->|scripts/blender/render_cards.py<br/>Cycles| E[public/images/*.webp]
  D --> F[Browser: three.js]
```

| Step | Command | Output | Committed? |
|---|---|---|---|
| Inspect | `npm run inspect` | Console report | — |
| Build parts | `npm run models:parts` | `models-src/parts/` | No (rebuilt) |
| Optimise | `npm run models:optimize` | `public/models/` | **Yes** |
| Both | `npm run models` | both | — |
| Product images | `npm run render:images` | `public/images/` | **Yes** |

The raw files in `models-src/raw/` are git-ignored. The site only needs the
committed `public/models/` and `public/images/` files, so nobody has to run
this pipeline to work on the site. You only need it to change the models
themselves.

Requirements: Blender 4.x on `PATH` (run headless with `-b`), Node 20+, and
ImageMagick (`magick`) for the product images.

---

## 1. The problem with the raw models

The source motorcycle comes as 227k triangles in about 60 meshes with generic
names (`Object_8` … `Object_100`). It is split **by material, not by part**:
one mesh holds all the painted bodywork, another holds every piece of glass,
another the whole frame together with the swingarm. A scroll-driven exploded
view needs the opposite: one object per physical part, each with a sensible
pivot point.

The helmet (580k triangles, 27.7 MB) has the same issue in its own form, and
its textures carry the original maker's logo.

## 2. Inspecting a model

```bash
npm run inspect
```

`scripts/inspect-glb.mjs` prints every node, its mesh, triangle count and
world-space centre. Names alone rarely identify a mesh. The way to map them
is to import the GLB into Blender and click through the meshes, or render
each one highlighted.

## 3. Building the parts (`build_parts.py`)

```bash
blender -b -P scripts/blender/build_parts.py -- bike   models-src/raw/h2.glb     models-src/parts/h2.glb
blender -b -P scripts/blender/build_parts.py -- helmet models-src/raw/helmet.glb models-src/parts/helmet.glb
```

Everything below happens in one headless Blender run, in this order.

### 3.1 Flatten the hierarchy

The import arrives as a tree of empties with transforms. Each mesh's world
matrix is copied, the mesh is unparented, the transform is applied into the
vertices, and every non-mesh object is deleted. After this step every vertex
is in world space and every object has an identity transform.

Blender axes at this point: **X = length (front of the bike is −X), Y =
width, Z = up.** The bike's centre line is at Y = −0.048.

### 3.2 Assign meshes to parts

Most meshes map straight to a part through `BIKE_GROUPS`, for example the
tyre, rim and disc meshes all go to `front_wheel`. Anything unlisted falls
into `frame`.

Four meshes contain several parts merged together. These are separated into
their **loose pieces** (connected islands of faces), and each piece is
classified by its bounding box with a small rule:

| Source mesh | Contains | Rule |
|---|---|---|
| `Object_81` | All painted bodywork | `x < −0.30` → front fairing; high and mid-length → tank; rear and high → tail; else side panels |
| `Object_38` | All glass | front half → front fairing; rear half → tail |
| `Object_95` | Frame and swingarm | rear and low → swingarm; else frame |
| `Object_100` | Engine covers and seat | high, mid-rear, wide → seat; else engine |

The helmet's node names carry a material suffix, so they are matched by
**longest prefix** (`HELMET_GROUPS`); otherwise `low_poly1` would be caught
by `low_poly`.

### 3.3 Join and set pivots

All pieces of a part are joined into one object named `PART_<id>`, and its
origin is moved to the centre of its bounding box. That matters twice at
runtime: the wheels spin around their own axle, and labels anchor to the
part's centre. The script prints a line per part:

```
PART front_wheel    tris  <count> centre (x, y, z) size (x, y, z)
```

The bike ends up as 14 parts: frame, front and rear wheel, front fork, front
fairing, cockpit, tank, seat, tail, side panels, swingarm, chain, exhaust,
engine. The helmet has four: shell, peak, vents, padding.

### 3.4 Remove the original branding

**Bike.** The source carries the real maker's raised lettering and nose
emblem as small loose islands of geometry. `remove_badges` walks every face
island with a flood fill, measures its bounds, and deletes it if it is under
4.5 cm and inside one of the `BADGE_RULES` boxes (tank sides, tail sides) or
matches the nose-emblem position. The boxes were found by rendering
candidate islands highlighted, and checked so that only badge pieces match.

**Helmet.** The logo is painted into the textures, not modelled.
`helmet_debrand.py` runs on the texture pixels inside Blender with numpy:

1. Build a mask of logo pixels (white lettering, red stripes) by colour.
2. Grow the mask by 2 px to catch antialiased edges.
3. Fill the hole from its surroundings, outward in (an iterative average of
   known neighbours), so the carbon weave continues through it.

The edited image is packed into the export, so the original file bytes are
not shipped.

### 3.5 Project the Unbolted wordmark

A decal here is real geometry, not a texture edit:

1. Cast a 49 × 49 grid of rays at the surface through the decal rectangle,
   using a BVH of the part in world space.
2. Collect every face that is hit and faces the viewer (normal · view > 0.2).
3. Copy those faces into a new mesh, pushing each vertex 0.8 mm along its
   normal so it sits just above the paint.
4. Give it UVs by flat projection onto the rectangle, and a transparent
   material (`UB_Wordmark`) using `models-src/decals/wordmark.png`.

The bike gets the wordmark on both sides of the tail. The helmet gets one on
the back of the shell, at a point found by a ray cast from behind.

### 3.6 Model the brakes and sprocket

The source had flat solid discs. Their faces are deleted (by material), and
real parts are built from 2D profiles, extruded, and joined into the wheels:

- **Front rotors (×2, 330 mm):** an outer ring with two staggered rows of 30
  drilled holes, an inner carrier with six lightening holes, and ten
  floating-rotor buttons.
- **Rear sprocket:** 42 teeth drawn as a trapezoid profile per tooth, five
  lightening holes, five bolts.

Profiles are Blender 2D curves filled even–odd, so a loop inside another
becomes a hole. Positions and radii were measured from the original plates.

### 3.7 Lights, glass and chrome

The source used one white material for the windscreen and both lenses, one
red for both lamp interiors, and one amber for all four blinkers.
`split_material` re-assigns individual faces to new materials based on where
each face's centre is:

| New material | Taken from | Where | Look |
|---|---|---|---|
| `UB_Windscreen` | white glass | front, above 0.8 m | smoked, 42 % opaque |
| `UB_HeadLens` | white glass | nose, low | clear, 12 % opaque |
| `UB_HeadLED` | red interior | front | chrome reflector, cool glow |
| `UB_TailLens` / `UB_TailLED` | white / red | rear, high | red LED, emissive |
| `UB_BlinkerFront` / `UB_BlinkerRear` | amber | mirrors / plate holder | amber, off by default |
| `UB_PlateLight` | amber | far rear | white glow |
| `UB_Mirror` | mirror material | all | polished metal |

The exhaust silencer is set to polished chrome, the headers to a titanium
tint and the rims to gloss black. The website switches these lamps on and
off by material name (see [rendering.md](rendering.md#lights)).

### 3.8 Export

One GLB with Y-up axes and all transforms applied. After export, three.js
sees **X = length (front is −X), Y = up, Z = width**.

## 4. Optimising for the web (`optimize.sh`)

```bash
./scripts/optimize.sh          # both
./scripts/optimize.sh bike     # one
```

Each model passes through [gltf-transform](https://gltf-transform.dev/):

| Step | What it does |
|---|---|
| `weld` | merges duplicate vertices so simplification can work |
| `simplify` | meshoptimizer decimation; bike keeps 80 % (error 0.0002), helmet 12 % (error 0.001) |
| `dedup`, `prune` | removes duplicate and unused data |
| `resize` | caps textures at 1024 px |
| `webp` | re-encodes textures as WebP, quality 82 |
| `draco` | geometry compression (edgebreaker) |

| Model | Raw | Shipped |
|---|---|---|
| `h2.glb` | 9.1 MB, 227k triangles | ~0.8 MB |
| `helmet.glb` | 27.7 MB, 580k triangles | ~0.9 MB |

The browser decodes Draco with three's `DRACOLoader`. Its WebAssembly decoder
is bundled by Vite and served from the site itself.

## 5. Changing a model safely

1. Edit `build_parts.py` (groups, rules, materials).
2. Run `npm run models`.
3. Run `npm run dev`. The console warns about any part in
   `src/config/parts.js` that is missing from the model, and any model part
   with no entry.
4. Re-render the product images if the look changed (see
   [product-images.md](product-images.md)).
5. Commit `public/models/` and `public/images/` together.
