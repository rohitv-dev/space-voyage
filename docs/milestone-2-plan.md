# Milestone 2 plan: Earth to the Boötes Void

Status: **approved 2026-12-23**, with references 06 to 10 in [notes.md](../references/notes.md). Built the same day; the look still awaits approval.

## What you will get

**Free flight comes first.** You start above Earth, and nothing moves until you do. Look around, circle the planets, drift among the stars or leave the galaxy, in any direction and for as long as you like. No flight ever starts by itself.

**The flight to the Boötes Void is a choice.** Pick it, and one unbroken flight of about 90 seconds leaves the solar system, passes streaking stars, rises out of the Milky Way, passes thousands of galaxies, and slows to a stop in the void, where almost everything goes dark. Look around as you like on the way. W, A, S, D, Space or C hands you the controls at once, F or Escape stops, wherever you are, and you can carry on later.

**Included:** warp travel, destinations, stand-ins for Earth, the Moon, the Sun and planets, a Milky Way seen from inside and outside, placeholder galaxies in a web with voids, and labels for what is real and what is imagined.

**Not included:** real catalogues, star systems to roam, detailed planets, other handcrafted places, the journal, sound.

## Decisions, all made 2026-12-23

1. **Looking back.** The void lies about 60 degrees above the plane of the Milky Way. Facing forwards, you would never see the galaxy you left. So the automatic flight turns to look back for a few seconds, then turns forwards again. Looking around yourself cancels it.
2. **How Earth looks.** Simple but smooth, with seeded clouds and oceans. A detailed one belongs with the star systems of Milestone 3.
3. **Galaxy colours.** The colours of reference 08, a little calmer: warm cores and blue arms.

## 1. The flight

Leaving 20,000 km above Earth and ending 700 million light-years away means growing the distance by a factor of e about 40 times. At one steady rate, half the flight would be the empty gap between the planets and the nearest stars. So each stretch gets its own pace:

| Seconds | You see | Distance from Earth at the end |
| --- | --- | --- |
| 0 to 8 | Earth shrinks, the Moon passes | 1 million km |
| 8 to 18 | Planets, then the Sun becomes a star | 1 light-year |
| 18 to 38 | Stars streak past, and dust thins out | 2,000 light-years |
| 38 to 54 | The Milky Way seen whole, looking back | 1 million light-years |
| 54 to 78 | Galaxies streak past, along threads of the web | 500 million light-years |
| 78 to 90 | Slowing down as the last galaxies fall behind | 700 million light-years |

**Speed.** Free flight keeps today's rule: speed grows with the distance to the nearest place, so you drift near a planet and cross a galaxy in seconds with the same keys. Shift goes faster. Far from everything, a sensible limit keeps you in control. Warp works on the logarithm of distance, with a smooth start and an eased arrival, so speed never jumps. This is a pure function with tests, apart from the drawing.

**Any destination.** The route is planned from wherever you are to any place. The Boötes flight is only its first use. A key opens a short list of destinations, and looking at a place and pressing F also goes there.

## 2. Precision

The nested frames of Milestone 1 stay as they are. New in this milestone:

- **Frames made on the way.** A galaxy or star gets its own frame only when you come close, and it is removed after you leave. A frame lookup among 20,000 takes 0.08 ms.
- **Moving through cells.** Stars and galaxies belong to cells of space. Positions sent to the graphics card are relative to the camera's own cell, never to a far origin, so nothing jitters.
- **Free flight must hold up anywhere,** not only along the Boötes route. Space is filled around the camera, whichever way it goes.
- **Test:** the whole route, and seeded random wanderings at every scale, are flown in the tests. No object may move by more than a tenth of a pixel beyond what the camera's own motion explains, at every handover.

## 3. What fills space

- **Seeds:** the contents of a cell depend only on its coordinates and one world seed, so a place is always the same when you return. Workers make cells ahead of the flight.
- **Sizes of cells:** stars near the Sun, stars of the whole disc, nearby galaxies, and far galaxies. Each size fades into the next, so nothing pops.
- **The web:** galaxies gather along threads and knots, following reference 10. Far fewer lie in between.
- **Known voids stay empty:** a list of surveyed regions sits beside the generator, which asks it before placing anything. The Boötes Void is the first entry, and a test checks that no imagined galaxy lands inside. Its few dozen real galaxies wait for the catalogues, and the label says so.
- **To settle first:** the void's size. Sources disagree, partly because they assume different rates of expansion. I used the 1987 survey by Kirshner and others: 221 megaparsecs away and 44 in radius, after converting to an expansion rate of 70. `world/handcrafted.ts` shows the sum.

## 4. Drawing it

`Scene` always draws one black hole today. It becomes a list of layers, each with the same small interface: resize, prepare, update, and its passes. The black hole becomes one layer, which rests when it is far away. Its look must not change.

- **Stars and distant galaxies:** the compute method of Milestone 1. The card culls, places and draws exactly the visible ones. Streaks come from how far each one moved on screen during the frame, with its light spread along the streak, so it does not brighten.
- **Galaxies up close:** soft volumes of light and dust with procedural spiral arms, not flat pictures. They are drawn at reduced resolution and rebuilt from past frames.
- **The Milky Way** is the one expensive object of this flight. The same model is used from inside and outside, so the two views always agree.
- **Earth and planets:** perfect spheres worked out per pixel, so no polygons show. Earth gets a thin glowing atmosphere, following reference 06.

## 5. Performance

Target: 12 ms of the 16.6 ms available at 1080p on the GTX 1660 Super.

| Pass | Budget |
| --- | --- |
| Stars and streaks | 2.0 ms |
| Distant galaxies | 2.0 ms |
| The nearest galaxy, or the planets | 4.5 ms |
| Rebuilding from past frames | 1.5 ms |
| Exposure, bloom, tone mapping | 1.0 ms |
| Spare | 1.0 ms |

These are targets, not measurements. The galaxy volume is the riskiest, so it is timed early, in stage 2. New cells are uploaded a few per frame, so travel causes no spikes.

## 6. Stages, and who builds what

1. **Base** (lead session, alone): layers in `Scene`, cells with seeds and workers, surveyed regions, the warp function and route tests. Settles and commits every interface.
2. **Speed check** (lead): a rough galaxy volume, timed. **If it misses the budget, I come back to you with options.**
3. **Parts** (two or three Sonnet 5.6 agents at medium effort at a time, each with its own files, once the work is clearly parallel):
   - A: placeholder galaxies and the web
   - B: star and galaxy streaks
   - C: Earth, Moon, Sun and planets
   - D: choosing destinations and labels
4. **Milky Way** (lead): inside and outside.
5. **The whole flight** (lead): pacing, fades, look back, slow frames.
6. **Review**: the usual loop, then your approval.

Agents run types and unit tests only. The lead alone uses the graphics card, because overlapping work spoils timings.

## 7. Checks

- `tools/journey.mjs` also flies this route: about 90 seconds, no pops, no frame over 25 ms.
- It also flies by hand: around Earth, across the disc of the Milky Way, and out in a direction other than the void, with the same limits.
- Fixed shots: Earth, the Sun among the planets, streaking stars, the Milky Way from outside, a galaxy passing, the web, and the void.
- The shots of Milestone 1 must stay the same, apart from the usual few pixels.

## 8. Main risks

| Risk | Response |
| --- | --- |
| Close galaxies are too slow | Timed in stage 2. Fewer steps, lower resolution, or passing them at a greater distance |
| Fades between cell sizes show as popping | Long overlaps, and the frame check from Milestone 1 |
| Streaks flicker at very high speed | Spread each light over its whole path during the frame, and cap the length |
| The void looks like nothing happened | Pass a dense thread of the web just before it, so the darkness is felt |
