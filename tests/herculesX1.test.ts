import { describe, expect, it } from 'vitest';
import { placedDiscs } from '../src/render/blackhole/BlackHoleLayer';
import { nearestSite, sitesOf } from '../src/render/bare/site';
import { horizonRadiusMetres } from '../src/physics/orbits';
import { displacement, move } from '../src/space/frames';
import { PARSEC } from '../src/space/units';
import { add, dot, length, normalize, scale, sub } from '../src/space/vec3';
import { FASTER, shareAt } from '../src/world/clock';
import { handcrafted, neutronPlaces, sagittariusA, sun } from '../src/world/handcrafted';
import { HER, streamPath, SWING } from '../src/world/herculesX1';
import { inHorizons } from '../src/world/neutronStars';
import { orbitTo } from '../src/world/orbiting';

const her = neutronPlaces.find(({ name }) => name === 'Hercules X-1')!, star = her.companion!;
const degrees = 180 / Math.PI;
const sight = normalize(displacement(sun.position, her.position));
/** Clock seconds for one orbit. */
const orbit = (HER.days * 86400) / FASTER;

describe('Hercules X-1', () => {
  it('is where it was measured, its star a measured way off', () => {
    expect(length(displacement(sun.position, her.position)) / PARSEC).toBeCloseTo(6100, 0);
    expect(length(displacement(her.position, star.position))).toBeCloseTo(HER.separation, -3);
    expect(handcrafted.places()).toContain(star);
  });

  it('is hidden from the Sun by its star for between 5 and 6 hours of each orbit', () => {
    const steps = 20000;
    let hidden = 0;
    for (let i = 0; i < steps; i++) {
      orbitTo(star.orbit!, (i / steps) * orbit);
      // In star radii. The point towards the neutron star lies within the ball's outline as seen from there.
      const toStar = displacement(her.position, star.position);
      const e = scale(toStar, -1 / star.radius), d = scale(sight, -1);
      // From the neutron star towards the Sun.
      const along = -dot(e, d);
      if (along > 0 && length(add(e, scale(d, along))) < 1) hidden++;
    }
    orbitTo(star.orbit!, 0);
    const hours = (hidden / steps) * HER.days * 24;
    expect(hours).toBeGreaterThan(5);
    expect(hours).toBeLessThan(6);
  });

  it('sends a stream from the tip of its star, ahead of its star on its way, round into its disc', () => {
    const toStar = displacement(her.position, star.position), up = her.fed!.axes(100)[1], normal = star.axis!;
    const tip = HER.tip * star.radius, end = 0.7 * her.fed!.disc.discOuter * horizonRadiusMetres(1.5);
    const path = streamPath(toStar, normal, up, tip, end, 32);
    // The tip reaches towards the neutron star and no further than it.
    expect(length(path[0].at)).toBeCloseTo(HER.separation - tip, -2);
    expect(HER.tip).toBeLessThan(HER.separation / star.radius);
    expect(dot(normalize(path[0].at), normalize(toStar))).toBeCloseTo(1, 9);
    expect(length(path[31].at)).toBeCloseTo(end, -1);
    expect(dot(normalize(path[31].at), up)).toBeCloseTo(0, 9);
    // The star moves along normal x toStar, and the gas, which keeps that turning, runs ahead of it.
    const ahead = normalize([
      normal[1] * toStar[2] - normal[2] * toStar[1], normal[2] * toStar[0] - normal[0] * toStar[2], normal[0] * toStar[1] - normal[1] * toStar[0],
    ]);
    expect(dot(normalize(path[15].at), ahead)).toBeGreaterThan(0.4);
    // At the end it goes round the way the disc turns, more along the rim than straight in.
    const last = sub(path[31].at, path[30].at), round = normalize(sub([0, 0, 0], path[31].at));
    const along = normalize([up[1] * path[31].at[2] - up[2] * path[31].at[1], up[2] * path[31].at[0] - up[0] * path[31].at[2], up[0] * path[31].at[1] - up[1] * path[31].at[0]]);
    expect(dot(normalize(last), along)).toBeGreaterThan(Math.abs(dot(normalize(last), round)));
    // A flight ends on that side, so that the stream is seen crossing over beside the star.
    expect(dot(her.arrival.way!, ahead)).toBeLessThan(0);
  });

  it('is a ball with its star in the sky, the clock at true speed close by', () => {
    const beside = move(her.position, [8 * her.radius, 0, 0]);
    const { site } = nearestSite(sitesOf([]), beside, 200000)!;
    expect([site.hole, site.companion, site.rich]).toEqual([her, star, undefined]);
    expect(shareAt(handcrafted.places(), beside)).toBeCloseTo(1 / FASTER, 9);
  });

  it('has a disc round its ball, leaning to the orbit and swinging round it', () => {
    const disc = placedDiscs(handcrafted.places(), sagittariusA).find((one) => one.key === her.name)!;
    expect(disc.over).toBe(true);
    expect(disc.place.radius).toBe(horizonRadiusMetres(1.5));
    expect(disc.ball).toBeCloseTo(inHorizons(her.neutronStar), 9);
    const { discInner, discOuter } = disc.place.blackHole;
    expect(discInner).toBeGreaterThan(2 * disc.ball!);
    // A flight ends outside the disc, and near enough for the disc to be traced.
    expect(her.arrival.distance * her.radius).toBeGreaterThan(2 * discOuter * disc.place.radius);
    for (const seconds of [0, SWING.shown / 3, SWING.shown * 0.8]) {
      const [x, y, z] = disc.turning!(0, seconds);
      expect([length(x), length(y), length(z), dot(x, y), dot(y, z), dot(z, x)].map((v) => Math.abs(Math.round(v * 1e6) / 1e6))).toEqual([1, 1, 1, 0, 0, 0]);
      expect(Math.acos(dot(y, star.axis!)) * degrees).toBeCloseTo(SWING.lean, 6);
    }
    expect(length(sub(disc.turning!(0, 0)[1], disc.turning!(0, SWING.shown)[1]))).toBeCloseTo(0, 9);
  });
});
