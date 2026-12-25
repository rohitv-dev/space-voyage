// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ballRim, ballWidening, seenShare, surfaceAngle, surfaceAngleByImpact } from '../src/physics/ball';
import { horizonRadiusMetres } from '../src/physics/orbits';
import { fadeTaken, gatherStars } from '../src/render/bare/gather';
import { nearestSite, rbh1Site, sitesOf } from '../src/render/bare/site';
import { visibleBodies } from '../src/render/bodies/visible';
import { finalAngle, impactFromView, pathFromImpact } from '../src/physics/schwarzschild';
import { buildTable, lookupAngle, radiusAtAngle } from '../src/physics/table';
import { displacement } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { dot, length, normalize, scale, sub } from '../src/space/vec3';
import { searchAll } from '../src/ui/search';
import { readStars } from '../src/world/catalogue/read';
import { celestial } from '../src/world/directions';
import { handcrafted, milkyWay, neutronPlaces, sunPosition } from '../src/world/handcrafted';
import {
  BRIGHTENINGS_APART, brighteningsPerSecond, inHorizons, makeNeutronStar, neutronStars, shownTurn, slowedBy, TRUE_FROM, turnedBy,
  type NeutronStar,
} from '../src/world/neutronStars';
import { Space } from '../src/world/space';
import { cachedCells } from './cachedCells';

const LIGHT = 299792458;
const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const real = neutronStars(sunPosition);
const made = Array.from({ length: 4000 }, (_, seed) => makeNeutronStar(seed));
const all = [...made, ...real.map((place) => place.neutronStar)];

describe('light round a ball', () => {
  const radius = 12000 / horizonRadiusMetres(1.4);

  it('looks wider than it is and shows more than half', () => {
    // From an independent numerical integration.
    expect(ballWidening(radius)).toBeCloseTo(1.2352, 4);
    expect(seenShare(radius)).toBeCloseTo(0.7548, 4);
    // A huge ball bends nothing to speak of: half the surface, and plain geometry.
    expect(seenShare(1e4)).toBeCloseTo(0.5, 3);
    expect(surfaceAngleByImpact(1e4, 6e3)).toBeCloseTo(Math.asin(0.6), 3);
    expect(surfaceAngle(1e4, 3e4, 0.2)).toBeCloseTo(Math.asin(3 * Math.sin(0.2)) - 0.2, 3);
  });

  it('meets the surface where direct integration says, up to the edge and no further', () => {
    const edge = radius * ballWidening(radius);
    expect(surfaceAngleByImpact(radius, 0)).toBe(0);
    for (const b of [0.5, 2, 2.6, 3, 0.999 * edge, edge]) {
      const angle = surfaceAngleByImpact(radius, b)!;
      expect(1 / radiusAtAngle(pathFromImpact(b), angle, 4000), `b=${b}`).toBeCloseTo(radius, 5);
    }
    expect(surfaceAngleByImpact(radius, edge * (1 + 1e-9))).toBeUndefined();
  });

  it('does the same for an observer close by', () => {
    const distance = 3 * radius;
    const edge = Math.asin((radius * ballWidening(radius)) / (distance * ballWidening(distance)));
    for (const seen of [0.1, 0.9 * edge, edge]) {
      const angle = surfaceAngle(radius, distance, seen)!;
      const path = pathFromImpact(impactFromView(distance, seen));
      // The observer's own angle along the path, found by the same direct integration.
      let from = 0, to = finalAngle(path) - angle;
      for (let i = 0; i < 40; i++) {
        const middle = (from + to) / 2;
        if (radiusAtAngle(path, middle + angle, 1000) - radiusAtAngle(path, middle, 1000) > 1 / radius - 1 / distance) from = middle;
        else to = middle;
      }
      expect(radiusAtAngle(path, from, 4000), `seen=${seen}`).toBeCloseTo(1 / distance, 4);
      expect(radiusAtAngle(path, from + angle, 4000), `seen=${seen}`).toBeCloseTo(1 / radius, 4);
    }
    expect(surfaceAngle(radius, distance, edge * 1.001)).toBeUndefined();
    expect(surfaceAngle(radius, distance, 3)).toBeUndefined();
  });

  it('is given by the shader\'s table right up to the edge, at the sizes of real neutron stars', () => {
    const table = buildTable();
    const sizes = [...real.map((place) => inHorizons(place.neutronStar)), 11000 / horizonRadiusMetres(2), 13000 / horizonRadiusMetres(1.2)];
    let worst = { error: 0, size: 0, share: 0 };
    for (const size of sizes) {
      const edge = size * ballWidening(size);
      // Even steps across the disc, and ever closer to its edge.
      const shares = [...Array.from({ length: 401 }, (_, i) => i / 400), ...Array.from({ length: 10 }, (_, i) => 1 - 10 ** -(i + 3))];
      for (const share of shares) {
        const path = pathFromImpact(share * edge);
        // The table holds nothing for a ray straight in: its nearest column stands for it.
        const error = Math.abs(lookupAngle(table, path, 1 / size) - surfaceAngleByImpact(size, share * edge)!);
        if (!(error <= worst.error)) worst = { error, size, share };
      }
    }
    expect(worst.error).toBeLessThan(1e-4);
  });
});

describe('neutron stars', () => {
  it('are the same from the same seed, of every kind, and sound', () => {
    expect(makeNeutronStar(7)).toEqual(makeNeutronStar(7));
    expect(new Set(made.map((star) => star.kind))).toEqual(new Set(['quiet', 'young', 'fast', 'magnetar']));
    for (const star of all) {
      expect(inHorizons(star)).toBeGreaterThan(1.8);
      // Slower at its equator than anything circling just above, or it would fly apart.
      const orbit = LIGHT * Math.sqrt(horizonRadiusMetres(star.solarMasses) / (2 * star.radius));
      expect((2 * Math.PI * star.radius) / star.turn).toBeLessThan(orbit);
      expect(length(star.axis)).toBeCloseTo(1, 9);
    }
  });

  it('never brighten more than once a second, as they are shown to turn', () => {
    const step = 0.01, hours = 36000;
    for (const star of [...made.slice(0, 200), ...all.slice(made.length)]) {
      const rate = (from: number) => ((turnedBy(star, from + step) - turnedBy(star, from) + 2 * Math.PI) % (2 * Math.PI)) / step;
      for (const from of [0, 1.3, hours]) expect(rate(from)).toBeCloseTo((2 * Math.PI) / shownTurn(star), 6);
      const whole = Math.ceil(hours / shownTurn(star)) * shownTurn(star);
      expect(turnedBy(star, whole + 1)).toBeCloseTo(turnedBy(star, 1), 8);
    }
    // At the slowest and the fastest shown: a fifth of a turn, or whatever keeps brightenings apart, takes a second or more.
    const limit = [TRUE_FROM, TRUE_FROM - 0.001].map((turn): NeutronStar => ({ ...made[0], turn }));
    for (const star of [...all, ...limit]) {
      expect(turnedBy(star, 1)).toBeLessThanOrEqual(2 * Math.PI * BRIGHTENINGS_APART + 1e-12);
      expect(brighteningsPerSecond(star)).toBeLessThanOrEqual(1);
    }
  });

  it('show the slow real one as it is and slow the Crab, and say how they really turn', () => {
    const of = (name: string) => real.find((place) => place.name === name)!;
    expect(slowedBy(of('RX J1856.5-3754').neutronStar)).toBe(1);
    expect(slowedBy(of('Crab pulsar').neutronStar)).toBeCloseTo(240, 9);
    // Nothing on them is seen to turn yet, so no word of slowing.
    expect(of('Crab pulsar').about).toContain('turns 30 times a second.');
    expect(of('PSR J0437-4715').about).toContain('turns 174 times a second.');
    expect(of('Crab pulsar').about).toContain('mass and size are assumed');
    expect(of('PSR J0437-4715').about).toContain('mass and size are measured');
  });

  it('are found by name, the three that are listed, at their real places', () => {
    for (const place of neutronPlaces) {
      expect(searchAll(place.aliases![0], handcrafted.places())[0]).toBe(place);
      expect(place.origin).toBe('handcrafted');
      const same = real.find((one) => one.name === place.name)!;
      expect(length(displacement(place.position, same.position))).toBe(0);
    }
    expect(neutronPlaces.map((place) => place.name)).toEqual(['RX J1856.5-3754', 'PSR J0437-4715', 'Crab pulsar']);
    expect(searchAll('Vela pulsar', handcrafted.places())).toEqual([]);
  });

  it('are sites with a ball, measured in the horizon radii of their mass', () => {
    for (const place of neutronPlaces) {
      const { position, neutronStar } = place;
      const beside = { frame: position.frame, offset: [position.offset[0] + (8 * place.radius) / position.frame.unit, position.offset[1], position.offset[2]] as const };
      const found = nearestSite(sitesOf([]), beside, 200000)!;
      expect(found.site.hole).toBe(place);
      expect(found.site.horizon).toBeCloseTo(horizonRadiusMetres(neutronStar.solarMasses), 6);
      expect(found.site.ball).toBeCloseTo(inHorizons(neutronStar), 9);
      expect(found.distance).toBeCloseTo(8 * found.site.ball, 6);
    }
    expect(rbh1Site.ball).toBe(0);
    expect(rbh1Site.horizon).toBe(rbh1Site.hole.radius);
  });

  it('have their edge where the ray of the ball\'s own impact is seen', () => {
    const radius = 12000 / horizonRadiusMetres(1.4);
    for (const distance of [1.3 * radius, 8 * radius, 1e5]) {
      expect(impactFromView(distance, ballRim(radius, distance))).toBeCloseTo(radius * ballWidening(radius), 6);
    }
  });

  it('are a point from afar, nothing from very far, and no point once the ball is drawn', () => {
    const place = neutronPlaces[0], lens = { scale: [0.83, 0.466], size: [1920, 1080], density: 1 } as const;
    const seenFrom = (radii: number) => {
      const { position } = place;
      const at = { frame: position.frame, offset: [position.offset[0], position.offset[1], position.offset[2] + (radii * place.radius) / position.frame.unit] as const };
      return visibleBodies([place], { position: at, right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], fov: 50 }, lens)[0];
    };
    expect(seenFrom(1e6)).toBeUndefined();
    const far = seenFrom(5000);
    expect(Math.max(...far.light)).toBeGreaterThan(0);
    expect(far.disc).toBe(0);
    expect(seenFrom(8)).toBeUndefined();
  });

  it('keep the real stars around them, but not twice one that is drawn exactly', async () => {
    const space = new Space(cachedCells(), { stars: readStars(new Uint8Array(file('stars.bin')).buffer, JSON.parse(String(file('star-names.json'))) as unknown) });
    const place = neutronPlaces[0];
    await space.settle(place.position);
    const at = scale(displacement(milkyWay.position, place.position), 1 / LIGHT_YEAR), blocks = space.realStars!.blocks;
    const data = new Float32Array(8 * (space.stars.count * space.stars.capacity + blocks.count * blocks.capacity));
    const imagined = gatherStars([space.stars], at, [], data).count;
    const all = gatherStars([space.stars, blocks], at, [], data);
    expect(all.count - imagined).toBeGreaterThan(100);
    // The first real one, taken over by its visit.
    const nearest = blocks.find(space.realStarsAt, false, (_x, _y, _z, distance) => distance)!;
    const visit = { found: nearest, kind: 'star' as const, share: 1, place };
    const { taken } = gatherStars([space.stars, blocks], at, [visit], data);
    expect(taken).toHaveLength(1);
    const lum = () => data[8 * taken[0].index + 3];
    expect(lum()).toBeGreaterThan(0);
    fadeTaken(data, taken, () => {});
    expect(lum()).toBe(0);
    visit.share = 0;
    fadeTaken(data, taken, () => {});
    expect(lum()).toBe(taken[0].luminosity);
  });

  it('stand where they are measured, their axes set on the sky', () => {
    const expected: [number, number, number, number, number][] = [
      // Parsecs, degrees of right ascension and declination, position angle, tilt.
      [1900, 83.633, 22.014, 124, 61], [293, 128.836, -45.176, 131, 64],
      [123, 284.149, -37.91, 40, 50], [156.96, 69.316, -47.253, 300, 70],
    ];
    expect(real).toHaveLength(expected.length);
    real.forEach((place, i) => {
      const [parsecs, ascension, declination, angle, tilt] = expected[i];
      const way = displacement(sunPosition, place.position), sight = normalize(way);
      expect(length(way) / (parsecs * 3.26156 * LIGHT_YEAR)).toBeCloseTo(1, 4);
      expect(dot(sight, celestial(ascension, declination))).toBeCloseTo(1, 6);
      expect(dot(place.neutronStar.axis, sight)).toBeCloseTo(-Math.cos((tilt * Math.PI) / 180), 6);
      // North and east on the sky, from neighbouring points of the chart.
      const north = normalize(sub(celestial(ascension, declination + 0.01), celestial(ascension, declination)));
      const east = normalize(sub(celestial(ascension + 0.01, declination), celestial(ascension, declination)));
      const turned = (Math.atan2(dot(place.neutronStar.axis, east), dot(place.neutronStar.axis, north)) * 180) / Math.PI;
      expect((turned + 360) % 360).toBeCloseTo(angle, 1);
    });
  });
});
