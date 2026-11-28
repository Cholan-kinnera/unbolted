# Runtime rendering

How the browser loads the models and draws them every frame, on both pages.

## Scene setup

| Piece | File | Details |
|---|---|---|
| Renderer | `src/scene/renderer.js` | WebGL, transparent canvas, ACES filmic tone mapping, sRGB output, pixel ratio capped at 2 (1.5 on mobile), PCF shadows on desktop |
| Lighting | `src/scene/environment.js` | three's procedural `RoomEnvironment` prefiltered into an environment map (no HDRI download), one shadow-casting key light, a cool rim light from behind, and a ground plane that only shows shadows |
| Loading | `src/scene/loader.js` | one shared `GLTFLoader` + `DRACOLoader`, with byte-level progress for the preloader |

The canvas is transparent and fixed behind the page, so the CSS gradient and
the giant background word show through it.

## From GLB to animatable parts

`buildParts(root, partMap)` in `src/scene/parts.js`:

1. Finds every top-level `PART_<id>` object. A part with several materials
   loads as a group of meshes, so only the top level is kept.
2. Matches each to its entry in `src/config/parts.js` (label, spec, explode
   offset, stagger delay, whether it spins).
3. Turns on shadows and **clones every material**. The source shares
   materials between parts; cloning lets the hover highlight tint one part.
4. Stores the rest position, so the explode is always computed from it and
   never drifts.

`groundAndCenter` then puts the model's lowest point on y = 0 and centres it.

Before the first frame, `renderer.compileAsync` compiles every shader and
`initTexture` uploads every texture, so no frame hitches mid-scroll. On the
scroll page the helmet is fetched when the detail section comes into view;
in the showroom it loads in the background a few seconds after the bike.

## Materials

`src/config/finish.js` corrects the source materials and applies the paint.

- **Fixes.** The source marks tyres and black plastics as perfect mirrors
  (metallic 1, roughness 0), which turns them white under studio light.
  `FIXES` sets realistic metalness, roughness and clear coat per material.
- **Decals.** `UB_*` decal materials are drawn transparent with a polygon
  offset, so they always sit on top of the paint instead of flickering
  against it.
- **Editions.** Four finishes, each with an upper colour, lower colour,
  pinstripe colour, metalness and frame colour. Switching animates the
  colours.

### Livery shader

Each edition is two-tone: the upper paint fades into a darker lower colour
under a pinstripe that rises towards the tail.

The split is a plane through the assembled bike, `LIVERY_PLANE = [-0.1, 1.0,
0.0, -0.6]`. At load, the signed distance of every paint vertex from that
plane is **baked into a vertex attribute** (`livery`). Because the value is
stored per vertex rather than computed from world position each frame, the
paint stays on the panels when the bike comes apart.

The standard material is extended with `onBeforeCompile`:

```glsl
float v = vLivery, aa = fwidth(v) * 1.2;
diffuseColor.rgb = mix(uLower, diffuseColor.rgb, smoothstep(-0.14, -0.004, v));
float s1 = 1.0 - smoothstep(0.0022 - aa, 0.0022 + aa, abs(v));          // main stripe
float s2 = 1.0 - smoothstep(0.0009 - aa, 0.0009 + aa, abs(v + 0.012));  // hairline
diffuseColor.rgb = mix(diffuseColor.rgb, uStripe, max(s1, s2 * 0.85));
```

`fwidth` keeps the stripes antialiased at any zoom. The Blender product
renders build the same plane with shader nodes, so photos and the live model
match.

## The explode

`applyExplode(parts, explode)` turns one number, `explode` (0 to 1), into
every part's position:

```
local    = clamp((explode − delay × 0.65) / 0.35, 0, 1)
position = rest + offset × easeOutCubic(local)
```

Each part travels during its own 35 % window of the range, starting at its
`delay`. Early parts (wheels) lead and later ones (engine) follow, which
reads as the bike being unbolted in sequence. Wheels also rotate with the
same value.

## Scroll page: one timeline, plain numbers

`src/animations/timeline.js` builds a single GSAP timeline scrubbed by the
whole page through ScrollTrigger, with Lenis for smooth scrolling.

- **1 unit of timeline = 1 screen of scrolling.** Section lengths are set in
  screen heights (`hero 1.2, explode 4.5, detail 3.6, reassemble 2, helmet
  4.5` on desktop). The empty spacer `<div>`s get exactly those heights.
- **The timeline only tweens plain numbers** in
  `src/animations/state.js`: camera orbit angles, explode amount, wheel
  spin, label visibility, helmet entry and explode. It never touches three.js
  objects.
- **The render loop** (`update()` in `src/main.js`) reads those numbers
  every frame and sets the camera and parts from them.

Every frame is therefore a pure function of the scroll position, which is
why scrubbing backwards is always exact.

## Labels and hover

- **Labels** (`src/ui/labels.js`) are HTML. Each frame, every visible
  label's part centre is projected to screen space and written as a CSS
  transform, so nothing triggers layout. A label appears once its part has
  travelled most of its distance.
- **Hover** (`src/scene/picking.js`) raycasts at most once per frame, not on
  every mouse move, and pulses a green emissive tint on the part under the
  cursor. Touch devices skip it.

## Showroom

`src/showroom.js` reuses the same loader, parts, materials and explode, with
`OrbitControls` (damped, no pan, can't go below the podium) instead of a
scroll timeline. Hotspots fly the camera to a part, and the Unbolt button
tweens `explode` from 0 to 1. When exploded parts would sink into the
podium, the whole model lifts by the overlap and the camera rises with it.

### Lights

The lamp materials made in the pipeline (`UB_HeadLED`, `UB_TailLens`,
`UB_Blinker*`) are found by name.

- **Hazards** (`setBlinkers`) flash both blinker materials every 340 ms.
  While lit they skip tone mapping, so they read as light, not paint.
- **Night mode** (`src/scene/nightRig.js`, `?mode=night`) fades the studio
  lights down and brings up real light sources. All of them exist from the
  start at zero intensity, so turning night on never recompiles a shader.

| Source | Type | Behaviour |
|---|---|---|
| Headlight | `SpotLight` with a shadow map | throws a beam across the floor; the front wheel and fender cast shadows |
| Headlight beam | additive cone mesh | visible light shaft: brightest at the lamp, fading along its length and towards its edges |
| Tail light | `SpotLight` with a shadow map | aimed backwards and down |
| Blinkers ×4 | `SpotLight` each | sit just outside each lens and aim where it faces |

Every lamp uses inverse-square falloff and is attached to the part that
carries it, so it travels with that part when the bike comes apart. The
lamp glass doesn't cast shadows, so it can't block its own light.

**Bloom.** Bloom is an `EffectComposer` with `UnrealBloomPass`. It is
created the first time night mode is switched on, and only used while night
is up, so the day view costs nothing extra. Its threshold is low enough for
saturated red and amber, which are much less bright than white, to glow.

### Road mode

Road mode (`?scene=road`, the Road button) swaps the podium for an outdoor
scene and puts switchgear on screen. Its code is loaded with dynamic
`import()` the first time it is opened, so the normal showroom doesn't pay
for it.

- **Scene** (`src/scene/road.js`): a city street in the evening, all
  procedural. Asphalt and paving slabs are canvas textures (the asphalt
  has a roughness map, so the lamp leaves a soft sheen); kerbs, low walls
  and rows of buildings with lit windows, merged into one mesh with one
  emissive window texture. The street lamp over the bike is the only real
  light: a shadow-casting `SpotLight`, a glowing lens and an additive shaft
  of light. The other lamps down the street are glowing heads and additive
  pools on the road, so they cost almost nothing. The studio's key and rim
  lights turn dim and cool, and bloom stays on, so the lamps glow in the
  evening too. Night mode darkens the sky, fog and fill.
- **Side stand:** the bike leans 0.11 rad onto a procedural stand, sized
  so its foot meets the road at that lean.
- **Engine model** (`src/ride/ride.js`): one state object. Press start and
  the starter cranks the engine for 0.85 s, it catches with a puff of
  smoke and flares, then idles. A cold engine idles at about 1,900 rpm and
  settles to 1,150 over about 20 s; it cools again while switched off.
  rpm follows the throttle with separate rise and fall rates; at 11,500 the
  limiter cuts ignition for 60–90 ms at a time. The state has room for
  gears and speed when riding is added.
- **Controls:** buttons with `aria-pressed`, pointer capture on the
  throttle (hold, or drag up for part throttle), and keys: Space/W
  throttle, E start, Q/R indicators, H headlight, Z hazards.
- **Indicators per side:** `prepareBlinkers` patches the blinker materials
  so each fragment knows which side of the bike it is on, and
  `setBlinkers(root, 'left' | 'right' | 'hazard' | 'off')` lights one side
  or both. The night rig's blinker spots follow the same side.
- **Smoke** (`src/scene/smoke.js`): one draw call of soft points recycled
  from a fixed pool, emitted from the silencer's outlet (found from the
  exhaust part's rear-most vertices). Puffs on start and on hard blips, a
  trickle at idle, more white vapour while the engine is cold.
- **Adaptive quality:** if frames take over 22 ms for about two seconds,
  Road mode drops the pixel ratio to 1, then turns off the lamp's shadow.

## Sound

`src/audio/sound.js` synthesises almost every sound with the Web Audio API.
The one recording is Road mode's cold start (`src/audio/h2-cold-start.mp3`,
359 KB, same-origin, fetched only when Road mode opens).

| Sound | When | How it is made |
|---|---|---|
| Studio ambience | always, quietly | a soft D-add9 pad (D3 A3 E4 F♯4), each note two detuned triangle waves swelling on its own slow cycle, under a breathing low-pass filter, with low air noise |
| Whoosh | the bike explodes and reassembles, the helmet unbolts; Unbolt; switching bike and helmet | pink noise through low-pass and band-pass filters swept up and back down, a smooth bell-shaped swell, panned across |
| Engine rev | the bike rides off (it pans away to the left and fades); night mode switches on | rendered once, sample by sample: an inline four's exhaust pulses (rpm ÷ 30 a second, the four cylinders slightly unequal) ringing through four pipe resonances (92 Hz–1.5 kHz), a faint supercharger whine, soft saturation; idle 1,150 rpm → 5,200 rpm → settle |
| Indicator relay | each blinker on and off | a short band-passed click and a small resonant tone, higher for on than off |
| Night ambience | night mode | wind (band-passed noise with slow gusts) and two warbling crickets, scheduled as groups of three or four chirps |
| Cold start | Road mode, START | a recording of a real cold start: the starter (the on-screen crank lasts as long as it does, 1.1 s), the catch and flare, then the idle, looped with an equal-power crossfade across its seam. As the revs climb above idle it crossfades into the live engine and back as they fall; its playback rate lifts slightly to meet the synth. If it can't load, the synthesised starter and idle play instead |
| Live engine | Road mode, above idle | an `AudioWorkletProcessor` (`src/audio/engine-worklet.js`) running the same exhaust-pulse model continuously from `rpm`, `throttle`, `fire`, `starter` and `cold` parameters: starter-motor whine while cranking, uneven firing when cold, a supercharger whistle that climbs with load, compression pulses and pops when the limiter cuts |
| Supercharger chirp | Road mode, throttle snapped shut from high revs | a falling 3.9 → 1.5 kHz tone with a rush of band-passed air |
| Street ambience | Road mode | only a faint low hum of the distant city (low-passed noise with a slow drift), and quiet crickets at night, so the engine is what you hear |

Everything passes through a shared room reverb (a synthetic 1.8 s impulse),
a gentle compressor and a high-shelf cut, so the effects sit in one space.
On the landing page the cues fire from the animated state, not from the
scroll position, so they land on the beat you see even while the scrub
smoothing catches up.

Browsers only allow audio after a click, tap or key press, so the audio
graph is created on the first one. Until then the Sound button pulses. The
mute choice is stored in `localStorage` (`unbolted-sound`), audio pauses
while the tab is hidden, and a muted page suspends the audio context
completely.

## Performance

- Pixel ratio capped at 2 (1.5 on mobile).
- **Mobile** (under 768 px wide or a coarse pointer) gets no shadows, a
  shorter timeline with one detail stop, and no hover or cursor parallax.
- Raycasting runs once per frame at most. Labels write only transforms.
- Shaders and textures are warmed before first draw.
- On `pagehide`, every geometry, material, texture and the renderer are
  disposed.
- Desktop holds about 60 fps through the whole scroll.
