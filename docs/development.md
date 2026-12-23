# Developing Space Voyage

## Where things are

| Folder | Holds | Rule |
| --- | --- | --- |
| `src/physics` | Light bending and orbits | No Three.js. Tested against known answers |
| `src/space` | Nested frames, positions, vectors | No Three.js. All 64-bit |
| `src/world` | Places, stars, seeded random numbers | Everything made up has the origin `imagined` |
| `src/flight` | Steering and automatic flight, to any `Place` | No Three.js |
| `src/render` | Everything drawn. Start at `Scene.ts` | Shaders live in `*.wgsl.ts` files |
| `src/debug` | Overlay, fixed shots, options in the page address | Used by the tools |
| `tools` | Checks that run the real game in Chrome | All built on `browser.mjs` |

`main.ts` only connects these parts. `Scene` draws one frame: stars, disc, past frames, ring and sky, finish. All passes share one `Camera` and one `Lens` (the light-bending table and the noise).

## Checks

| Command | What it does |
| --- | --- |
| `npm run check` | Types, tests and build |
| `npm run check:gpu` | Table accuracy, controls, quality scaling, flicker, and two full flights. Takes about 2 minutes |
| `node tools/sweep.mjs` | Times the slowest views. Fails above 12 ms at 1080p |
| `node tools/shots.mjs folder` | Saves the seven review shots. `sh tools/compare.sh folder` puts them beside the references |
| `node tools/truth.mjs "shot=tilted&move=orbit"` | Compares the fast picture with a perfect one |

The tools need Chrome. Sheets and comparisons also need ImageMagick, and timings need `nvidia-smi`. Pictures go to `captures/`, which Git ignores. Add options such as `?shot=tilted&distance=20` to the page address to open a view directly; `src/debug/options.ts` lists them all.

**Before and after a refactor,** capture the same shots and compare them. Scripted shots repeat almost exactly: a few pixels differ, because overlapping stars are added in a varying order.

**Publishing:** each push to `main` tests, builds and publishes the game to GitHub Pages, using `.github/workflows/pages.yml`.

## Things that are easy to get wrong

- **Timings:** another program on the graphics card spoils them. So does a lightly loaded card, which lowers its clock, so trust `sweep.mjs` and not the overlay.
- **Invalid pixels:** the glow spreads one invalid pixel into a large black box. Never take the square root of something that rounding can make negative.
- **WGSL:** `from` and `where` are reserved words.
- **WebGPU only:** `device.ts` creates the device itself, because Three.js would silently fall back to WebGL.
- **Reference images** are not in Git and must never reach the build.
