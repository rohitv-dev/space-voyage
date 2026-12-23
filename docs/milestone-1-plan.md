# Milestone 1 plan: Sagittarius A*

Status: **finished 2026-12-23**. This is the plan as approved, with what changed under Progress. For the code as it is now, see [development.md](development.md).

## What you will get

One unbroken flight. You start about 1 light-year out, where Sgr A* is smaller than a pixel, and end skimming its glowing disc. You can steer freely or press a key to be flown there. The look follows the approved set in `references/`.

**Included:** the black hole, its disc, a placeholder star field, basic flight, HDR and bloom, the debug overlay, and automatic quality scaling.

**Not included:** planets, galaxies, the full warp effect (Milestone 2), sound, menus, real star catalogues, spinning black holes, jets.

## 1. Keeping huge distances precise

Graphics cards work with about 7 significant digits. That is not enough to place a camera near a disc that is 27,000 light-years from Earth, so distant things would shake. Three rules prevent it.

**Nested frames.** A position is a frame plus a 64-bit offset inside it. Each frame has its own origin and unit.

| Frame | Unit | Typical reach | Smallest step at that reach |
| --- | --- | --- | --- |
| Universe | megaparsec | 10^27 m | about 1 AU |
| Galaxy | light-year | 10^21 m | about 200 km |
| System | AU | 10^17 m | about 20 m |
| Local | kilometre | 10^12 m | under 1 mm |

**Floating origin.** Each frame, the CPU subtracts the camera's position from everything in 64-bit. Only the small difference goes to the graphics card, so the camera always sits at zero and nearby things are always exact.

**Quiet handovers.** The camera moves into a smaller frame while the target is still far away, so any rounding is much smaller than a pixel. Entry and exit distances differ, so it cannot flicker between two frames. The camera's speed and heading carry across.

The black hole shader works in units of the hole's own radius, so its numbers stay between roughly 1 and a few hundred for any mass.

## 2. Bending the light

Marching every light ray in small steps is too slow for a GTX 1660 Super. A non-rotating hole is perfectly round, so each ray stays in a flat plane. All possible rays therefore fit in two small lookup tables. This is a published method (Eric Bruneton, 2020, "Real-time High-Quality Rendering of Non-Rotating Black Holes").

1. At startup, a compute shader fills the tables: where a ray ends up, and how far from the hole it is along the way.
2. Each pixel looks up where its ray crosses the disc. This gives the arch, the underside image and the photon ring with no special cases.
3. Pixels only march in small steps **inside** the disc, where the gas is.

The light-bending code sits behind one small interface, so a spinning version can replace it later.

### The disc

- **Shape:** soft and volumetric, thin near the hole and thicker outwards. The NASA images show a flat disc, so its close-up thickness is our own design and needs your eye.
- **Gas detail:** layered noise that moves with the orbiting gas. Inner gas orbits faster, which would wind the pattern up for ever, so overlapping copies fade in and out at different times.
- **Settings per hole:** mass, disc size, thickness, tilt, temperature and brightness.

### Two places where I bend the physics

- **Time:** at the real speed, the disc's inner edge takes about 33 minutes to go round, so it would look frozen. I suggest running the gas about 80 times faster, or roughly 25 seconds per orbit.
- **Doppler contrast:** seen edge-on, true physics makes the approaching side up to about 80 times brighter, so the other side would vanish. I suggest softening it to look like reference 1. The true value stays in the code as a setting.

## 3. Reusing past frames around the black hole

The disc is drawn at half width and half height, a quarter of the pixels, with a slightly different sample position each frame. Past frames fill in the detail.

Normal methods, including Three.js's own, fail here. They assume that light travels straight and that each pixel shows one solid surface. Here light curves, the gas is moving, and one patch of disc can appear in several places.

For each pixel:

1. **Remember the gas, not the pixel.** Store which point of the disc it mostly shows, and which image that is (direct, underside or ring).
2. **Wind it back.** Rotate that point back along its orbit by one frame.
3. **Find where it was on screen.** Bend its light through the *previous* camera. Because rays stay flat, this is a search along one line and takes a few table lookups.
4. **Check it.** Reject the old colour if it came from a different image, a different depth or off screen. Limit it to the range of colours nearby, to stop ghost trails.
5. **Blend** old and new. Trust the old frame less when the camera moves quickly.

Two histories are kept: one for the direct image and one for the lensed images. One history would smear them where they overlap.

The background sky and the photon ring are drawn at full resolution every frame. They are cheap with the tables, and too fine to rebuild from a smaller image.

**Fallback:** if a past frame is rejected, that pixel uses blurred neighbours for a few frames. If ghosting still shows, I will shorten the history and spend more steps instead.

## 4. The rest of the picture

- **Speck to disc:** when far away, the hole is drawn as a point with the same total light as the full version. The two cross-fade at a few pixels wide, so nothing pops.
- **Stars:** seeded 3D stars, generated in a worker and culled by compute. Density and colour follow reference 5, but darker. They are labelled as imagined, and the hole bends their light.
- **Finish:** HDR, adaptive exposure, bloom, filmic tone mapping, then temporal anti-aliasing for the stars. Fine dithering prevents banding.
- **Flight:** speed grows with distance from the nearest object and eases down on approach. A soft limit stops the camera at about 1.6 times the horizon radius. There is no crash or failure.

## 5. Performance

Target: 60 fps at 1080p on your GTX 1660 Super. That allows 16.6 ms per frame. I am aiming for 12 ms, to leave room for spikes.

| Pass | Budget |
| --- | --- |
| Disc (half width and height) | 6.5 ms |
| Rebuilding from past frames | 1.5 ms |
| Sky, stars and photon ring | 1.8 ms |
| Exposure, bloom, tone mapping, anti-aliasing | 2.2 ms |
| **Total** | **12.0 ms** |

These are targets, not measurements. Stage 3 tests the riskiest one early.

- **Automatic scaling:** if frames run long, the disc's resolution drops first, then its step count. Quality tiers set the limits.
- **No hitches:** all shaders compile behind the title screen, before the flight starts.
- **Overlay:** GPU time per pass, frame-time graph, memory use, current frame and distance. Chrome rounds GPU timings to about 0.1 ms by default, so I will average many frames.
- **Real GPU only:** captures and timings run in your installed Chrome. The script stops if it finds a software renderer.

## 6. Tools and structure

Exact pinned versions: `three` 0.188.0, `@types/three` 0.188.0, `typescript` 7.1.2, `vite` 8.4.5, `vitest` 5.1.2, `@playwright/test` 1.66.1, `@webgpu/types` 0.1.74.

```
src/
  physics/    light bending, orbits, Doppler (no Three.js imports)
  space/      frames, positions, floating origin
  world/      one provider interface; Sgr A* is the first handcrafted place
  flight/     steering, autopilot, speed control
  render/     black hole, history, stars, post effects, quality scaling
  debug/      overlay, fixed camera shots
tests/        physics and space
tools/        capture and compare script
```

**WebGPU only:** Three.js switches to WebGL by itself when WebGPU is missing. I will create the WebGPU device first and hand it over, and show a clear message if that fails.

**References stay out of the game:** the build check fails if anything from `references/` reaches the output.

### Physics tests, against known answers

- Shadow radius seen from far away: 2.598 horizon radii.
- Slight bending of distant rays: matches Einstein's formula, 2 x horizon radius / distance.
- Gas at the inner edge moves at half the speed of light, and seen face-on has a frequency shift of 0.707.
- The lookup tables agree with slow, exact ray tracing, including close to the photon ring.
- Positions survive a round trip through every frame, and handovers move the view by less than 0.1 pixel.

## 7. Stages

Each stage ends with passing tests and at least one commit.

1. **Foundation.** Project setup, WebGPU check, overlay, nested frames and tests.
2. **Light bending.** Physics, tables and tests. Shows a plain test disc with the correct shape.
3. **Speed check.** A rough volumetric disc, timed on your GPU. **If it misses the budget, I will come back to you with options before going on.**
4. **The disc.** Gas detail, colour and Doppler brightening.
5. **Past frames.** Reuse, rejection and ghosting tests with a moving camera.
6. **Surroundings.** Stars, sky, and the change from speck to disc.
7. **Finish.** Exposure, bloom, tone mapping, flight and quality scaling.
8. **Review.** The loop below, then your approval.

### Review loop

Seven fixed shots: speck, first shape, tilted (reference 2), edge-on (reference 1), lensed stars (reference 3), skimming (reference 4), and inside the disc. I will also record the whole flight and check it for flicker, popping and slow frames.

I will put each shot beside its reference, list the three weakest things, fix them, and only then show you.

## 8. Main risks

| Risk | Response |
| --- | --- |
| The disc is too slow up close, where it fills the screen | Tested in stage 3. Fewer steps, lower disc resolution, or thinner gas |
| Ghost trails in fast-moving gas | Separate histories and strict rejection. Shorter history if needed |
| The photon ring shimmers | Full resolution, with its brightness averaged across each pixel |
| Being inside the disc looks like fog | No reference exists, so I will show you this shot early, in stage 4 |

## Progress

**Stages 1 to 3 done, 2026-12-23.** Speed check passed on the GTX 1660 Super at 1080p, with a rough disc:

| Disc resolution | Slowest view tested | Budget |
| --- | --- | --- |
| Half width and height | 2.0 ms (of 18 views) | 6.5 ms |
| Full | 5.4 ms (of 6 views) | 6.5 ms |

- The final gas needs more detail than this version, so expect the cost to rise.
- The card lowers its clock under light load, which can more than double the timings shown in the overlay. Use `tools/sweep.mjs` for real figures. Automatic quality scaling must react to missed frames, not to raw GPU time.
- The inside-disc view is plain fog so far. Stage 4 must solve it.
- The overlay's worst frame time reads 67 to 100 ms in short captures. Startup is the likely cause, but this is not confirmed. Check it in stage 7.

**Stage 4 built, 2026-12-23, awaiting approval of the look.** Slowest view at half resolution: 4.6 ms of 6.5 ms (inside the disc, 9 views tested). At full resolution the inside view takes 12 ms, so frame reuse in stage 5 is essential.

- Gas is thinned around the camera, so flying through the disc shows streams instead of fog. This is artistic, not physical.
- Fixed captures use full resolution. Fine dither and a dotted photon ring remain until stage 5.
- The skimming shot now dips in the middle like reference 4. An earlier version arched up only because the camera was badly placed.
- Fixed a jagged tear at right angles to the hole, found by the user. The `side-on` shot and a test guard against it.
- Close to the hole, the approaching side burns out to white. Adaptive exposure in stage 7 must control it.

**Stage 5 built, 2026-12-23.** The disc is traced at half resolution and rebuilt at full resolution from past frames.

- **Following the gas:** each patch is wound back along its orbit, and its light is bent through the previous camera. The disc's direct and lensed images are kept apart, because they move differently.
- **Fast gas:** close to the camera, gas streams past and changes brightness, so its history counts less there. Turning the camera does not count as streaming.
- **Photon ring:** drawn at full resolution. Its exact edges are solved for, since it can be a tenth of a pixel wide. The lensed image uses the same method where it is under 8 pixels wide.
- **Quality:** `tools/truth.mjs` compares the fast picture with a converged one during camera moves at 720p. Results: 42 to 47 dB outside the disc and 38 dB inside it.
- **Speed at 1080p, slowest of 12 views:** 8.1 ms (disc 4.4, past frames 1.1, ring and tone mapping 2.6). The budget for disc, past frames, ring and sky together is 9.8 ms, so the sky has about 1.7 ms.
- **Known limits:** gas entering at the screen edge is softer for a few frames. The inside view keeps slight grain.

**Stage 6 built, 2026-12-23.** The sky, and one unbroken flight from a light-year out.

- **Stars:** 400,000 seeded 3D stars, made in a worker and labelled as imagined. Compute places both bent images of each one through a lens map refreshed every frame, and draws only the visible ones.
- **Glow and dust:** per pixel, along the bent ray. Far from the hole the lookup table is too coarse, so the weak-field series takes over. A test checks that the two agree.
- **Speck:** below about 9 pixels in radius the hole fades to a point, and the disc's passes rest below 3. Artistic: the point is never fainter than a bright star.
- **Flight fix:** inertia now smooths the throttle, not the speed. Before, a fast approach from far away flew straight through the hole.
- **Arrival at 1080p:** a light-year in 7.9 s with Shift held. 476 frames, worst 17.1 ms, none over 20 ms.
- **Speed at 1080p, slowest of 12 views:** 8.9 ms of the 9.8 ms allowed so far (stars 0.5, disc 4.3, past frames 1.1, ring, glow and tone mapping 3.0).
- **Left for later:** exposure and bloom (stage 7), and faint beading along dark lanes at low angles (stage 8).

**Stage 7 built, 2026-12-23.** Exposure, bloom, automatic flight and quality scaling.

- **Finish:** `src/render/post/` meters the bright parts of the view, adapts like an eye, adds a small glow, then applies the filmic curve and a fine dither against banding.
- **F flies to the hole:** 14.7 s from a light-year out, worst frame 17.2 ms. Any steering takes back control. Tests cover awkward starting points.
- **Quality tiers:** high, medium and low, picked by a short speed test at startup or with G. Inside a tier, late frames lower the disc's resolution first, then its steps. `tools/slow-check.mjs` slows the game on purpose to see detail drop and recover.
- **Fixed:** a ragged inner rim up close, caused by the search for past gas overshooting after it had converged. The hottest gas no longer turns pink.
- **Speed at 1080p, slowest of 12 views:** 9.5 ms of the 12 ms budget (stars 0.4, disc 4.3, past frames 1.1, ring and sky 2.9, finish 0.8).
- **Not tested:** real weak graphics cards. The low tier has only run on the GTX 1660 Super.
- **Softer amber, after the user found it too bright beside the sky:** lower brightness and saturation, a deeper red rim, and exposure no longer brightens distant views. Awaiting approval.
- **Stronger glow, asked for by the user:** only bright gas glows, and the light is added on top, so the sky keeps its contrast. The shadow is mostly spared, so it stays black.
- **Fixed black boxes while moving the camera, found by the user:** rounding at the hole's exact centre made one invalid pixel, which the glow spread. `tools/flicker-check.mjs` drags the camera and guards against it.
- **Re-timed in stage 8:** see below.

**Stage 8 built and Milestone 1 approved, 2026-12-23.** Flaws fixed after comparing with the references.

- **Bent images:** the disc's lensed image is now solved exactly at full resolution everywhere, like the photon ring. This removed the grain in the lower arc, and one of the two layers rebuilt from past frames. It is drawn as a thin sheet, so its strands look crisper than in a full volume.
- **Fine strands:** strands too thin for a pixel fade to a softened copy of the noise, then to their average.
- **Three weakest things, fixed:** the inner gas was one smooth bright band (deeper lanes), glow spilled into the shadow (now held back more), and the outer rim looked cut off (it now cools to dark red).
- **Full flight at 1080p:** `tools/journey.mjs` checks every frame from a light-year out to arrival. 884 frames, no pops, worst 16.9 ms.
- **Known limits:** the lower arc shows faintly through the front of the disc.
- **Speed at 1080p with the card free, slowest of 18 swept views and 5 fixed shots:** 9.2 ms of the 12 ms budget (stars 0.4, disc 3.4, past frames 0.7, ring and sky 4.1, finish 0.7). Inside the disc: 8.3 ms.
