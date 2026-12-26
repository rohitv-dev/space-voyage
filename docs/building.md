# Building on the game

How to add things, and what not to break. How each part works is in [development.md](development.md). Paths are under `src/` unless they start with `tests/`, `tools/` or `docs/`.

## The map

`main.ts` loads the catalogues, makes the graphics device (`render/device.ts`), then `Space` (stars and galaxies around the camera, made in workers), `Voyage` (camera and places) and `Scene` (drawing). It waits for the first cells and every shader, times two hard views to pick a quality, and starts the loop. Each frame: `Controls.read` gives input, `Voyage.step` moves the world and the camera, `Scene.render(voyage.moment(...))` asks each layer `update`, draws those that show, and `post/Finish` adapts the exposure, adds glow and tone maps.

Uses go one way: `physics`, `space` → `world` → `flight` → `game` → `render`, `ui` → `main.ts`. `world`, `physics` and `space` know nothing of Three.js or the page. `flight` and `game` use only types and view maths from `render`.

- A thing that exists is a `Place` (`world/types.ts`). The ones placed by hand are listed in `world/handcrafted.ts`; the list of destinations, search, labels, flights and picking follow from that list.
- A `Place` says what it is with one field: `blackHole`, `neutronStar`, `body` (star, planet, moon), `galaxy`, `cluster`, `trail` or `empty`.
- Positions are a frame and a 64-bit offset (`space/frames.ts`). Frames nest (universe, galaxy, system, local), each with its own unit (`space/units.ts`). Take differences with `displacement(from, to)`, in metres. Only small relative numbers go to the card.
- `radius` is metres. `arrival.distance` and `closest` are in radii. A hole's radius is its horizon; bent light is computed in horizon radii.

## Recipes

Every recipe ends with: `npx vitest run tests/<its file>.test.ts`, then `npx tsc --noEmit`, then a picture (`node tools/shots.mjs look name="shot=name"`, or `name="beside=Name"`). Put `&` between options inside the quotes.

### A neutron star

1. `world/neutronStars.ts`: one entry in `REAL`. Copy `RX J1856.5-3754`. Give at least one alias, the sources in a comment, and `size` only if mass and radius are measured.
2. `tests/neutronStars.test.ts`: add its name to the list in "are found by name" (nearest first), and a row to the table in "stand where they are measured" (same order as `REAL`).
3. Optional shot in `debug/shots.ts`: `neutron('Its name')`, as `'neutron-star'` does.

Follows by itself: listed, searchable, label text, a point from afar, the bent ball up close (`render/bare/site.ts`) and its field lines when switched on (`world/magneticField.ts`, `render/field`). A look of its own for a `kind` is a uniform set in `BareHoleLayer.lookAtBall` and a branch in `lensPicture` that nothing else takes; `BALL_LIGHT` is strongly blue, so a warm tint needs about 1.6 red to 0.7 blue to be seen. `unlisted: true` makes it but lists nothing. A cloud round it is data too: a `WindShape` in `world/wind.ts` (copy `VELA_WIND`, sizes in light-years, sources in a comment) and `wind:` on its row. One layer draws the nearest one, and it shows in the bent sky. Add its `shot=` views as `vela` and `vela-inside`, and check `tests/wind.test.ts`.

### A nebula

A cloud seen from outside and flown into (Eta Carinae, the Red Rectangle, Apep, GLIMPSE-17775, PDS 70, WASP-12b, the Pillars of Creation, the threads of Perseus A). `world/<name>.ts`: a `NebulaShape` (`world/nebula.ts`: form, size, numbers, tints, glows, seed, its point from afar), a place with `nebula: setNebula(shape, axis)`, sources in a comment; add it to `places` and `nebulae` in `world/handcrafted.ts`, and `hd` or `hip` if the star catalogue has it. A shape the forms cannot make is a new form: a name at the **end** of `NEBULA_FORMS`, a file in `render/nebula/forms/` with a function that lays its parts into a `NebulaGas` with `nebAdd` (each with how far off it is, so that empty space is leapt over), and a branch in `traceNebula` (`render/nebula/nebula.wgsl.ts`). Add `shot=` views (as `eta-carinae`, `-side`, `-inside`) and check `tests/nebula.test.ts`. Read a surface's noise where the ray meets the surface, not under each sample, or it smears into streaks.

### A small black hole with a companion star

1. `world/smallHoles.ts`: a `Pair`, added to `PAIRS`. Copy `GAIA` (dark) or `CYGNUS` (with a disc: a `blackHole` without `bare`, with `galaxyLook: SMALL_DISC_LOOK`). `sky` is right ascension and declination in degrees. `companion.body.glow` comes from `luminosityOf(absolute magnitude)`, and `reach` is how far in light-years its point is seen. Set `companion.hip` if the star catalogue has the star, or it is drawn twice.
2. `tests/smallHoles.test.ts`: find it in `smallHolePlaces` and add it to the tables of numbers you want held (place and mass; period and distance) and to `holes` (flights and drawing).

Follows: both listed and searchable, the orbit, the disc (`placedDiscs`), the bent sky with the star in it (`sitesOf`). The hole stands still and the star circles it. It is taken to be among the Milky Way's stars.

### A black hole alone, placed by hand

Make a `Place` with `blackHole`, `radius: horizonRadiusMetres(solarMasses)`, `closest: 1.6`, an `arrival`, and a position in frames of its own (copy `system` and `near` from `place()` in `smallHoles.ts`), and put it in `places` in `world/handcrafted.ts`.

- Dark: `blackHole: bareHole(solarMasses)` (`world/blackHoles.ts`). `render/bare/site.ts` picks it up, with the Milky Way around it.
- With a disc: give disc numbers and an `axis` (the disc's pole). `placedDiscs` picks it up, with the full near view made for Sagittarius A*, its crowd of imagined stars included.
- Check with `tests/smallHoles.test.ts` and `tests/bareHole.test.ts`, and fly there (below).

Imagined ones are rules, not places: `SMALL_HOLES` in `world/imaginedHoles.ts`.

### A star cluster

`world/cluster.ts`: a `ClusterShape` (seed, how many stars are drawn, core, edge and half-light radius, the mix of kinds, the glow) and its places; copy `omegaCentauri`. `render/cluster` draws one layer for one cluster (`Scene.ts`), and `bare/SiteSky.ts` its glow from a hole in the middle. A second needs a layer of its own in `Scene`. Check `tests/cluster.test.ts`.

### A rare imagined one

`world/blueprints.ts`: a variant with a rarity, the values it sets (within the blueprint's safe ranges) and its label; the maker reads the values (`holeOf`, `lonePlace`). A new kind of thing needs a blueprint with a salt of its own, a `roll` in its maker, and a line in `FINDERS` (`debug/rare.ts`), so that `?rare=<variant>` starts beside one. Ring galaxies (`world/imaginedRings.ts`) are rolled by the galaxy's own number, which the far picture's shader rolls again (`ringOwn` in `web.wgsl.ts`, copied in `tests/volumeModel.ts`): change them together. Imagined nebulae (`world/imaginedNebulae.ts`) are rolled by cells of the Milky Way's space, and `game/ImaginedNebulae.ts` keeps the one in range as a place: further off than it can show, so that it fades in by its size on screen. Young stars' discs (`world/imaginedDiscs.ts`) are rolled by the imagined star, and made and forgotten with its visit (`game/Visits.ts`), in place of its planets; close pairs of stars (`world/imaginedPairs.ts`) likewise, their gas drawn by the nebula layer. Never roll for a real or handcrafted thing. Check `tests/blueprints.test.ts`, then `node tools/shots.mjs look name="rare=broad-disc"`.

### A galaxy's centre with measured numbers

`world/holes.ts`: a line in `REAL` by catalogue key (`NGC4594` is the Sombrero): `solarMasses`, `kind` (`quiet`, `feeding`, `jet`), `rate` (how strongly it feeds, 0..1), for a jet `jet` (copy `CEN_A_JET`) and if known `sky`. Put the source in a comment. For "none was found" use `NO_HOLE_FOUND`. Follows: the hole when the galaxy is visited, the button and B, the label, `?beside=Name&hole`. Check `tests/holes.test.ts`, then `beside=Name&hole`.

A galaxy placed by hand instead has `heart: theHole` (see `milkyWay`) and its home key in `OWN` in `holes.ts`, so that no second hole is made for it.

### A galaxy's own look

1. `world/catalogue/portraits.ts`: an entry at the **end** of `PORTRAITS` (its place in the list is its number). Copy `NGC4594`: `key`, `kind`, `shape` (lengths in galaxy radii; the fields are explained in `world/galaxyShape.ts`), `distance` (where a flight ends) and `small` (the picture from afar).
2. Judge the shape close up with `beside=Name`, then fit `small` until `tests/galaxy.test.ts` passes (it compares the two) and run `tests/portraits.test.ts`.

A new shape parameter touches `world/galaxyShape.ts`, `render/galaxy/shapeUniforms.ts`, `render/galaxy/galaxy.wgsl.ts`, `render/cells/web.wgsl.ts` if it shows from afar, and `tests/volumeModel.ts`. Left out, it must draw every other galaxy as before.

### A ring galaxy

`world/ringGalaxies.ts`: a `galaxy` shape with a `wheel` (up to two hoops, spokes; see `world/galaxyShape.ts`), placed by `ringGalaxy`. Then add it to `places` and `surveys` (`world/handcrafted.ts`) and `ringHomes` (`world/home.ts`), with a shot and a journal page. It has no picture from very far. Check `tests/ringGalaxies.test.ts`; `trace` in `tests/volumeModel.ts` draws it without the graphics card.

### A close pair of stars

`world/closePair.ts`: a place with `pair` at the middle, which is listed, and two star places that orbit it by real seconds (`body.dwarf` draws one smooth, heated and drawn out; with a `tip` it is a larger star, and has a surface). `render/ripples` draws the pair's gravitational waves, an illustration. The stars speak only from close by (`speaksWithin`, `listedWithin: 0`). Keep their `orbit.within` under their distance apart, or the camera watching the pair is carried off. Check `tests/closePair.test.ts`.

### A planet or a moon

- Planet: an entry at the **end** of `PLANETS` in `world/solarSystem.ts` (copy Mars; kind `rock` or `gas`, `orbit` as JPL gives elements and their change a century, `day` in hours, `pole`). At the end, because a planet's seed is its place in the list, and `planets[2]` is Earth. It orbits, turns and is listed by itself. Add a row to `tests/planets.test.ts` if `astronomy-engine` knows it.
- Moon: there is no table. Copy the Moon in `solarSystem()`: a path giving its offset from the planet in km at a time, an `Orbiting`, a position in the planet's frame, then add it to the returned `places`. A tiny one that only speaks from near has `moonlet`, as Daphnis. Check `tests/moving.test.ts` and `tests/world.test.ts`.
- Worlds of other stars: `world/trappist.ts` by hand, `world/planets.ts` by rules (changing rules changes every imagined world).

### A render layer

1. `render/<name>/<Name>Layer.ts` implementing `Layer` (`render/Layer.ts`), its shader in `<name>.wgsl.ts`. For a glowing volume extend `VolumeLayer` and copy `render/trail/TrailLayer.ts`. For a full-screen quad see the glare in `BlackHoleLayer`; for shapes, `BodiesLayer`.
2. `render/Scene.ts`: build it and put it in `layers`, furthest first. That is all: resize, prepare, reset, detail and hiding are looped. A mesh (not a quad) also needs a `warm` called from `Scene.prepare`: copy `render/field/FieldLayer.ts`, which places its own corners in a vertex shader.
3. If it covers the view and sets how much glow shows (alpha), add it to the `hole` line in `Scene.render`. To show in the bent sky round a dark hole, `bare/BareHoleLayer.ts` and `SiteSky.ts` take it by name.

Check `npm run check:shaders` (it builds the real `Scene`; a WGSL function behind a branch it does not take goes in `tools/shader-capture.ts`), then `npm run check:gpu`, and `node tools/sweep.mjs` with a shot of it.

### A debug shot

One entry in `shots` in `debug/shots.ts`: `?shot=name` works at once. `distance` in radii of `place`, angles in degrees. If it is dear, add it to the default list in `tools/sweep.mjs`; if its look must not drift, to `PARTS` in `tools/same-look.mjs`.

### A button or a key

- Key: a line in `KEYS` (`ui/keys.ts`) and an action of that name in `actions` (or `all`) in `ui/Controls.ts`. The types insist on it. Movement keys are in `flight/input.ts`.
- Button: in `ui/Bar.ts` (`this.button`, and `BarActions`) or in `index.html` with `onPress` in `Controls.ts`. A new panel on screen goes into `CONTROLS` and `COVERED`.
- A button that is there only sometimes: copy the Field button (`Bar.offerField`, `Controls.frame`). Its `hidden` works by the rule `#bar button[hidden]` in `index.html`.
- A switch for something drawn: the layer holds the flag, `Game` in `Controls.ts` is given it, and it gets an address option (`NAMES` and `Options` in `debug/options.ts`, set in `main.ts`) so that the tools can picture and time it, as `?field`.
- Both: the help card in `index.html`, the table in `README.md`, `tests/ui.test.ts` or `tests/controls.test.ts`, and `node tools/play-check.mjs`.

### A flight test

An entry in `flights` in `tools/journey.mjs`: `query` (where it starts), `fly(page)` with `press`, `drag`, `landed`, `wait`, and `least`/`most` seconds. Run `node tools/journey.mjs name`. It fails on a pop or a frame over 25 ms. For a quick time to one place: `node tools/fly-to.mjs "Name"`.

## Limits of today

Built for one place each. A second one needs the work named:

| Thing | Only for | A second one needs |
| --- | --- | --- |
| Pulsar cloud (`render/wind`) | any star with `wind`, the nearest one | only a `WindShape`; a new `form` (beside `torus` and `arcs`) needs its own branch in `wind.wgsl.ts` |
| Trail and shock (`render/trail`) | RBH-1 | its own data in place of `world/runaway.ts`, and `Site.trail` as more than yes or no |
| Jet (`render/jet`) | nearest of 3C 273 and visited galaxies | it takes any `Jet`; the glare and the distances in `jet.wgsl.ts` were made for 3C 273. One that swings round (`precession`, `helix.wgsl.ts`) is drawn only for holes placed by hand |
| Rings (`render/rings`) | Saturn and Daphnis | a layer with its own table; a gas planet's own rings are data (`body.rings`) |
| Great storm | data on the body, gas planets | nothing: give `storm` |
| Nebula (`render/nebula`) | the nearest one that shows | a place with `nebula` (and a form, if none fits) |
| Volume pictures (`volumePictures`) | shared by trail, cloud, nebula and jet | another volume needs its own, unless it can never be on screen with them and resets whenever it rests |
| Homes of small holes | the Milky Way | `render/bare/site.ts` sets `home` and `galaxy` for hand-placed ones |
| Bare sky and disc | one at a time, the nearest | two close together will not both show |

## Rules that keep it fast and right

- **Budget:** 12 ms a frame at 1080p on a GTX 1660 Super, no frame over 25 ms in flight.
- **Nothing compiled or built on the main thread in flight.** `prepare` starts every shader: `compileComputeAsync` for compute, `compileQuad` for quads and `compileAsync` for meshes, each with the right render target set. It must not run any of them. Heavy data is made once at start or in a worker. `BareHoleLayer.warm` then draws a pixel of each thing once; a layer whose first draw stalls needs the same.
- **Layers off when far:** `update` returns `rest` when nothing can be seen, and fades in before it shows. `cover` only when it hides everything before it.
- **A volume is worked on only where it can show** (`Volume.within`, `render/volumeRect.ts`): whoever changes how far a volume's light reaches (a trace in `.wgsl.ts`) changes its balls too, or it is cut off at a straight edge.
- **`reset`** forgets past frames after a jump. `resetWhenCovered` also while covered, for anything that would come back with old frames (it needs `reset`). `hideBehind` skips what a planet hides.
- **Light:** layers add linear light into a half-float picture; alpha says how much glow may show. A sunlit white surface is `SUNLIGHT`, a star's surface `STARLIGHT` (`render/bodies/visible.ts`); star and galaxy brightness is in `world/brightness.ts`. `Finish` adapts the exposure; the bare layer asks that it not close so far by a neutron star (`steadies`). Never output a number that is not finite.
- **Precision:** subtract in 64 bits, then send the small result. Give small things frames down to km. Do not compare places by object: a forgotten visit makes new ones, so use the key.
- **Same universe every time:** never change `WORLD_SEED`, a seed, or the order of random draws (roll all dice at once, as `holeOf` does). Add at the end of lists that number things.
- **Numbers bumped by hand:** `RULES` in `world/space.ts` when rules for imagined things change; `VERSION` in `game/spot.ts` when the saved form changes.
- **Never flash:** at most one brightening a second (`world/neutronStars.ts`).
- **Sizes:** `game/Pace.ts` takes the largest solid thing to be RBH-1's trail (`tests/world.test.ts`).

## Traps already met

| Symptom | Cause, and cure |
| --- | --- |
| Smooth sky smeared into streaks or rings | Every ray's steps started at the same depth, or the noise was finer than a step. Start them by blue noise; average several passes (`SiteSky` `SOFT`, `PASSES`) |
| Slanted lines in a smooth glow | A formula for the start depth. Use the blue noise table, as `Volume` does |
| Large black box for a frame | One invalid pixel spread by the glow: `sqrt` or `pow` of a negative number. Clamp, or multiply by hand (`sky.wgsl.ts`) |
| Grain or dust jumps when one layer hands over to another | The two read the noise along different axes. Give both the galaxy's axes (`axesOf`) |
| Stale or missing stars after an update | A partial buffer upload cut a full one down to its range. Add ranges only when no full upload waits (`StarField.changed`) |
| A mesh of your own draws nothing, and no error | Its triangles face away on screen and are culled (`side: DoubleSide`), or a `varying` of a value the vertex function sets was read before it ran: assign a `varyingProperty` inside an `Fn`, after the call |
| Shader passes the tests but the game says "reserved keyword" | `patch`, `from`, `where`, `target` and more are reserved in WGSL; naga lets some through. Run the game |
| Stall at first sight though "compiled ahead" | The renderer had a depth buffer, or the quad's own vertex shader was unknown. Keep `depth: false`, use `compileQuad` |
| A thing drawn twice, or too bright | Its sprite or catalogue star still shows. `CellSprites.hide`, `Place.hip`, `OWN` |
| Shader passes `check:shaders` but Chrome refuses it | naga is laxer (derivatives in branches, `&&` with `\|\|` unbracketed). Run the game. `from`, `where` are reserved; no local named like an input |
| First picture run in a new copy of the folder fails | Vite was still preparing the packages. Run it again |
| Slow frames or pops only under a tool | Reading frames back delays them. Never time and inspect in one run (`journey.mjs` flies twice) |
| Timings far too high | A lightly loaded card lowers its clock, or another program uses it. Trust `sweep.mjs`, close the other |
| A tool's page does not save or change quality | Options in the address turn both off; that is meant |

## Checks

| After changing | Run | Takes |
| --- | --- | --- |
| Anything | `npx tsc --noEmit`, the test file for it | seconds |
| World, game, flight, ui | `npm run test:quick` | 10 s |
| Before a commit | `npm run check` (tests, shaders, types, build) | about a minute |
| Shaders | `npm run check:shaders` | 2 s |
| A refactor of anything drawn | `node tools/same-look.mjs after`, against pictures taken before | a minute a part, three parts |
| A look | `node tools/shots.mjs folder name="..."`, side by side with the reference | seconds a picture |
| Speed of a view | `node tools/sweep.mjs` | a few minutes |
| Flying, or what appears on the way | `node tools/journey.mjs name,name`, or `fly-to.mjs` | the flight, twice |
| Start-up and memory | `node tools/measure.mjs start "shot=crab"` | 10 s a view |
| Controls | `node tools/play-check.mjs` | a minute or so |

Everything but the first four needs the graphics card: one tool at a time when timing.
