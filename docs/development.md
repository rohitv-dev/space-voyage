# Developing Space Voyage

## Where things are

| Folder | Holds | Rule |
| --- | --- | --- |
| `src/physics` | Light bending and orbits | No Three.js. Tested against known answers |
| `src/space` | Nested frames, positions, vectors | No Three.js. All 64-bit |
| `src/world` | Places, the solar system, cells of imagined stars and galaxies, the catalogues of real ones, surveyed regions | No Three.js. Everything made up has the origin `imagined` |
| `src/flight` | Steering, warp speed and automatic flight, to any `Place` | No Three.js |
| `src/game` | `Voyage.ts`: where the camera is, where it is going, and what is there. `Visits.ts`: places made from sprites. `Pace.ts`: the pace of flight. `lookedAt.ts`: what is looked at. `heart.ts`: the galaxy's black hole offered from inside it | No Three.js |
| `src/ui` | The list of destinations and its search, the label, the first choice (`Start.ts`), the hints, the help card, what the player has done (`seen.ts`), the buttons, the markers, keys and mouse (`Controls.ts` joins them to the game) | Plain page elements. `search.ts`, `pointer.ts`, `speed.ts`, `placing.ts`, `keys.ts`, `seen.ts`, `hints.ts` and `actions.ts` hold logic that is tested without a page |
| `src/render` | Everything drawn. Start at `Scene.ts` | Shaders live in `*.wgsl.ts` files |
| `src/debug` | Overlay, fixed shots, options in the page address | Used by the tools |
| `tools` | Checks that run the real game in Chrome | All built on `browser.mjs` |

`main.ts` only connects these parts.

**Layers.** `Scene` draws a list of layers, furthest first, then `Finish` turns their light into a picture. Every layer has the interface in `Layer.ts`, and says each frame whether it rests, shows, or covers all the layers before it. Close to the black hole, or to a planet or star that fills the screen, that layer covers everything before it, so those are not drawn. All layers share one `Camera`, which holds only directions. Each keeps its own `Eye`: the camera's position from the layer's own origin, in its own unit.

**Cells.** `CellStream` keeps cubes of cells filled around the camera, on several levels. Each level has cells twice as large, holding brighter objects. A `CellSource` decides what is in a cell, from its coordinates and the world seed alone. A worker runs it. `CellSprites` draws the result: `StarLayer` for stars, and `WebLayer` for galaxies, placed by the cosmic web of `world/web.ts`. `CellStream.find` can leave cells unread that are too far away to win: give it the lowest score a distance allows. The pace of flight does this every frame.

**Real stars and galaxies.** `world/catalogue/blocks.ts` cuts the catalogue once, at start, into blocks of at most 256 stars of one level of brightness that lie close together. `CellSprites` draws a block and `find` searches it as they do a cell: both are an `ObjectStream`. A star is seen as far as an imagined one of its brightness (`Found.reach`, in `cells[o + 5]` for the shader). What an object is for good is its `Identity`: cell and number, or catalogue key. Visits, hidden sprites and saved spots go by it. A star or galaxy becomes a `Place` only once picked, reached or chosen in the search (`world/catalogue/real.ts`, with `stars.ts` and `galaxies.ts`); the list holds light entries until then, and both catalogues are searched as one. A star's size is estimated in `physics/stars.ts`. Real galaxies are blocks in the universe's frame, in megaparsecs from the Sun. A galaxy's kind comes from its Hubble stage, and its own number, which the sprite shader turns into colour and arms, is chosen from its key to suit that stage (`ownOf`). A real galaxy place carries its key, radius, axis and `GalaxyShape`.

**Brightness.** `world/brightness.ts` holds the one rule for the imagined stars, the real ones and the Sun, with every number to tune: the Sun's brightness, the light of a point, its fade, the tints and the heat of a colour. The star shader is built from them. Imagined stars make way for real ones by how complete the catalogue is at their brightness as seen from the Sun (`STARS_KNOWN`: all are left out up to magnitude 6.8, none from 9.8), so that both together are as many as there should be. Imagined galaxies make way the same way, in blue magnitudes (`GALAXIES_KNOWN`), except near the plane of the Milky Way, where its dust hides the real ones (`DUST`). The same file says how much a galaxy's stars outshine other galaxies, seen from inside it (`GALAXY_SKY`, applied by `render/galaxySky.ts`). Change `RULES` in `world/space.ts` when the rules for imagined things change, so that saved spots are dropped.

**Stars of every galaxy.** The star cells belong to one `Home` at a time (`world/home.ts`): the Milky Way, another visited galaxy, or another handcrafted place in the list that `Space` is given. A home says how near the camera is for its size, and whether its stars are in reach. `Space` chooses, fades the old stars out before it refills the stream, and measures `starsAt` from the home's centre; the catalogue's stars stay the Milky Way's, with `realStarsAt`. So `streamsOf` gives each stream with its own camera position. A star's identity carries its home's key (`of`), and its frame lies inside its galaxy's, which `Visits` keeps as long as the star, or while its stars can be seen. The glow of the home gives way to them near the camera (`Space.givesWay`); other galaxies keep all of theirs. From inside another galaxy, F takes a star before any galaxy. A round galaxy's glow also dims from inside, or its stars would be drowned (`INSIDE_ROUND`).

**When things fail.** `world/worker.ts` replaces a worker that fails or does not answer. `CellStream` asks again, and gives up after three failures in a row: start-up then says so, and during play a quiet notice does, until a jump tries afresh. A lost graphics card stops the game with a message (`render/deviceLoss.ts`, `ui/Message.ts`). A `PlayerError` carries words meant for the player.

**From small picture to volume.** A galaxy far away is one flat sprite. As the largest visited one grows on screen, `GalaxyLayer` fades in as a volume, and `WebLayer` dims that one sprite by as much. `VolumeChoice` picks the largest galaxy in view, holds it until another is clearly larger, and fades one volume out before another in. As a sprite grows from 8 to 40 pixels it turns into a fitted picture of its volume (`galaxyVolume` in `web.wgsl.ts`); after changing how volumes look, fit that again. Planets, moons and nearby stars are perfect balls worked out per pixel, in `render/bodies`.

**Portraits.** A famous galaxy can have looks of its own in `world/catalogue/portraits.ts`, found by its catalogue key: its `GalaxyShape`, how near a flight to it ends, on the line from the Sun, and the numbers of its small picture. No drawing code names a galaxy. Its own number is above 1, by which `galaxyPortrait` in `web.wgsl.ts` finds those numbers; fit them again after changing its shape (`tests/galaxy.test.ts`). A spiral without a portrait has the same arms from afar to close by: `world/spiral.ts` for its stars, `render/galaxy/spiral.wgsl.ts` for both its small picture and its volume. A ring has noise laid round it, read only where the ring is, and short steps along the ray, lengthened where a ray runs so far along it that they would run out (`ringStretch`). It can be bent (a tip that changes with radius, `ringLift`, as in Centaurus A) and torn (ragged, flared ends with beads of new stars); `pink` turns some knots of new stars into clouds of glowing gas, and `lanes` draws narrow dark lanes wound as tight as rings, as in Andromeda (its number takes the place of the bar, which the volume does not draw); `haze` smooths a disc and ring into one fine-grained veil, gold only near the middle. `beaded` gives bold arms a thin brown lane along their inner edge, dust feathers and beads of new stars, breaks them into pieces with spurs, strings red clouds beside each lane and, with a companion, runs one arm on to it, and draws the same arms in the small picture (the Whirlpool); `size` shrinks a whole pattern within the galaxy's radius. `leading` makes a beaded galaxy ragged (Triangulum): two smoother arms of its four lead out from the middle, the disc is one soft, grainy cloud in which the arms are only brighter places, with many small clusters and pink clouds, a pale glow in place of a bulge and thin threads of dust; its small picture has softer arms. `cloud` is one great cloud of glowing gas (NGC 604). A negative `pitch` winds the other way. A `pair` of touching galaxies is one picture (the Whirlpool and NGC 5195): the host's volume draws the satellite as a round dusty glow (`companion`, worked out in closed form, not stepped through), and both sprites stand aside for it. The satellite has no volume of its own (`GalaxyShape.host`): `Visits` visits the host with it and keeps it as long (a visit's whole `host` chain stays), and near the satellite its own name and stars still come first (`COMPANION_REACH`). A galaxy with a halo dims from inside by the share of its light that is smooth (`smoothShare`). In the shader a galaxy's numbers are one `Shape`, unpacked from the uniforms that `shapeUniforms` fills, and `matterAt` adds up a function for each part. `tests/volumeModel.ts` copies the volume's arithmetic under the same names and in the same order: change both together.

**A bare black hole** (`render/runaway`) has no disc and nothing near it but stars. The smooth sky (trail, shock and galaxies) is drawn once from the hole into six views in one picture, a pass a frame in flight, and each pixel reads it where its bent ray comes from; near the shadow it averages rays across the pixel. The home's stars around it are drawn by `StarField`, twice each, with the light of `placeCellStar`: change both together.

**The quasar** (`world/quasar.ts`, `render/jet`). One `BlackHoleLayer` serves both holes with discs, turning the view to each hole's own axes; a `temperature` above 0.5 makes the disc blue-white and the sky behind it a faint haze. `JetLayer` draws the jet as a volume, its samples crowding where a ray passes nearest the axis, and the glare of the core at full size.

**Black holes of galaxies.** `world/holes.ts` gives each galaxy, by its home's lasting key, the same giant hole every time, or none. The shares and laws stand together at its top; real holes are listed with their measured masses. Nothing draws these yet, and `game/heart.ts` offers only holes that are drawn.

**Craters.** `rockLight` places them in eight ranges of sizes, up to two to a cell, so that their number grows as size shrinks without a step between ranges. All that names a crater, and the ground that decides whether it is there, is taken at its own middle, never at the pixel's, or it would be cut in pieces. Noise bends its rim, and the ground between has the slope of a height towards the sun; `CRATER_ROUGH` at 0 saves those reads.

**Quality near planets.** `detail` in `render/quality.ts` also says what rocky ground may cost: `bumps`, the slopes between craters, and `pairs`, how early the second crater of a cell shows. `BodiesLayer` eases to a new setting, so that nothing appears or vanishes at once. The start-up test times the black hole's disc and the low view `moon-low`, and takes the slower. `?ground=0.5` sets the ground's detail in the tools.

**Hidden galaxy.** `GalaxyLayer` does not trace what the largest solid disc hides (`hidingDisc` in `render/bodies/visible.ts`). It stops only well inside the edge, and keeps the past of the pixels it leaves, so that uncovered ground already has a settled picture. What comes out of that area takes this frame in place of its old past (`render/galaxy/cone.ts`).

**One light each.** A visited star or galaxy would be drawn twice: exactly, and by its sprite. `CellStream.objectAt` gives its number, and `CellSprites.hide` multiplies that sprite by 1 minus the share that the exact one has taken over. The sprite's position is worked out in 32 bits, off by about 1e-7 of its cell's size, so the hand-over must happen from well outside that error. A visited star's point has its sprite's light and tint: `starGlow` in `world/imagined.ts` and `placeCellStar` must stay the same.

**Jumps and refreshes.** `game/Jump.ts` runs a jump behind a black screen: it puts the camera where a flight would end (`arrivalAt` in `flight/flyTo.ts`), waits for the cells, and redraws afresh. `game/spot.ts` keeps the player's position in `sessionStorage`, only when the address has no options. Change its version when the saved form changes.

**Planets.** `physics/kepler.ts` puts each on its oval, tilted orbit from the elements in `world/solarSystem.ts` (JPL's table for 1800 to 2050), and `world/moon.ts` the Moon. At time 0 of the clock it is 23 December 2026. Each planet has a frame, whose origin is what moves; the Moon and Daphnis have offsets in their planet's frames. A body with a `day` turns: `BodiesLayer` turns its axes, so the light and the rings need nothing.

**The clock.** `world/clock.ts`. Everything moves and turns by one clock, `FASTER` (1,000) times faster than really at full pace; an imagined system has its own rate (`Place.faster`). The share of full pace depends on the camera's place alone: it eases to real speed from 2 radii down to 0.1 above a solid or cloudy ball, and from 150,000 km down to 10,000 from Saturn's rings. `Voyage` owns it, and a saved spot keeps its time.

**Worlds of other stars.** `world/planets.ts` makes a world from a seed and a few facts by rules, and the planets of an imagined star, which `Visits` makes and forgets with the star. `world/trappist.ts` is TRAPPIST-1. A planet of theirs has no frame: its offset in its system's frame is written anew each step.

**Moving places.** `Place.orbit` (`world/orbiting.ts`) is a path through time, and how near the camera must be to be taken along. `ORBITS_MOVE` stops all of them, and the turning. `game/carry.ts` moves them and takes the camera with the one it is by or flying to, less whatever a frame it is in already does. From beyond `PLANET_SEEN`, neither the label, F nor the pace of flight takes a planet. Shots are measured at time 0.

**Search.** `matchNames` in `world/matching.ts` scores names already made plain, so that a long list can keep them ready.

**Surveyed regions.** Sources ask `surveys.ts` before placing anything. Add a region there to keep it free of imagined objects. A region marked `dark` is also known to be nearly empty: inside it the sky of galaxies beyond it fades to a trace of the walls, while those that really lie within keep their light (`render/cells/voidSky.ts`), and the label gives the nearest galaxy. The label names places by `world/whereabouts.ts`, not by `nearest`, which sets the pace of flight.

**Looking during a flight.** `Voyage` keeps the automatic flight apart from what the player sees, so dragging cannot change its path or speed. A view the player turned swings back only for the arrival. Afterwards, near the goal, the movement keys start weak and grow to full over a few seconds of holding (`Voyage.gently`), or a short press would carry the ship most of the way in.

**Visiting.** An imagined star or galaxy becomes a `Place` with its own frames when the player picks it, or comes slowly near it. `Visits` keeps a few at once. Each takes over from its sprite over half a second, sets the pace of flight (`Pace`) by as much (slower where that would change the pace too fast, see `PACE_STEEPEST`; a galaxy, or a place that is always there, only near it or in the way, see `ABOUT`), and gives it back before its frames are removed. Among the imagined galaxies, the nearest one, whichever way it lies, sets a cruising pace that follows over seconds, and only one that the line of flight nearly hits brakes harder; once the player lets go, one roughly ahead brakes too.

## Checks

| Command | What it does |
| --- | --- |
| `npm run check` | Types, tests, shaders and build |
| `npm run check:shaders` | Every shader through a second compiler, without a browser or a graphics card. Takes seconds |
| `npm run check:gpu` | Table accuracy, controls, quality scaling, flicker, and all the flights of `journey.mjs`. Takes about 8 minutes |
| `node tools/sweep.mjs` | Times the slowest views. Fails above 12 ms at 1080p |
| `node tools/journey.mjs names` | Flies chosen routes, such as `void` or `earth,disc`, and looks for pops and slow frames. The pop flight runs as fast as the card draws; add `realtime` to fly it in real time |
| `node tools/shots.mjs folder` | Saves the review shots. `sh tools/compare.sh folder` puts them beside the references |
| `node tools/truth.mjs "shot=tilted&move=orbit"` | Compares the fast picture with a perfect one |

The tools need Chrome. Sheets and comparisons also need ImageMagick, and timings need `nvidia-smi`. Pictures go to `captures/`, which Git ignores. Add options such as `?shot=tilted&distance=20` to the page address to open a view directly; `src/debug/options.ts` lists them all. `beside=Sirius` starts beside a real star, at the shot's distance in its radii; `beside=Andromeda` beside a real galaxy, as a flight there ends. The shots `orion`, `orion-wide`, `big-dipper` and `southern-cross` look at the sky from beside the Sun, as do `andromeda-from-earth` and `magellanic`. `virgo` looks at the Virgo cluster from outside it. `clock=600` starts the planets' clock that many seconds of full pace in; scripted runs leave them standing there, unless `turning` is added. `jupiter` and `red-spot` set their own, at which the great storm is on the day side. A new option must be added to its list of names: only those turn off saving the player's place.

**Before and after a refactor,** capture the same shots and compare them. Scripted shots repeat almost exactly: a few pixels differ, because overlapping stars are added in a varying order.

**Publishing:** each push to `main` tests, builds and publishes the game to GitHub Pages, using `.github/workflows/pages.yml`.

**Shaders without the card.** `tools/shader-check.mjs` has Three.js write every shader into a device that does nothing, and checks each with naga (`naga-wasm`). It fails too if a function written in WGSL is in none of them: build what uses it in `tools/shader-capture.ts`. naga is not Chrome's compiler. It lets through some things Chrome refuses, such as a derivative or `textureSample` where pixels may take different branches, `&&` mixed with `||` without brackets, and a loop with no way out. So a pass does not replace running the game.

- Keep `naga-wasm` at exactly 31.1.0.
- Use it only in `tools/`, never in `src/`.
- If it is abandoned or changes hands, switch to the official `naga-cli`.

**Planets** are also tested against `astronomy-engine`, a development dependency, within the errors JPL states for its elements (`tests/planets.test.ts`).

## Things that are easy to get wrong

- **Reading frames back** delays some of them. Never time and inspect frames in the same run.
- **Timings:** another program on the graphics card spoils them. So does a lightly loaded card, which lowers its clock, so trust `sweep.mjs` and not the overlay.
- **Invalid pixels:** the glow spreads one invalid pixel into a large black box. Never take the square root of something that rounding can make negative.
- **WGSL:** `from` and `where` are reserved words.
- **WebGPU only:** `device.ts` creates the device itself, because Three.js would silently fall back to WebGL.
- **Speed of imagined things:** cells, like everything, are measured from the camera in 64 bits. Only the small result may go to the graphics card.
- **Reference images** are not in Git and must never reach the build.
