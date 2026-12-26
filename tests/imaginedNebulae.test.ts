import { describe, expect, it } from 'vitest';
import { findRare } from '../src/debug/rare';
import { shots, viewFromShot } from '../src/debug/shots';
import { readSpot, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { visibleBodies, type PixelLens } from '../src/render/bodies/visible';
import { nebulaShare } from '../src/render/nebula/share';
import { displacement, move, rebase } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { length, scale, sub } from '../src/space/vec3';
import { NEBULA } from '../src/world/blueprints';
import { earth, handcrafted, milkyWay, sun } from '../src/world/handcrafted';
import { fixedHomes } from '../src/world/home';
import { NEBULAE, nebulaIn, nebulaShape } from '../src/world/imaginedNebulae';
import { Space } from '../src/world/space';
import type { Nebulous } from '../src/world/types';
import { cells, still } from './setup';

type Cell = [number, number, number];
/** Every nebula in a box of cells round the Sun. */
const found = () => {
  const [x, y, z] = scale(displacement(milkyWay.position, sun.position), 1 / (LIGHT_YEAR * NEBULAE.cell)).map(Math.floor);
  const all: { cell: Cell; cloud: NonNullable<ReturnType<typeof nebulaIn>> }[] = [];
  for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) for (let k = -12; k <= 12; k++) {
    const cell: Cell = [x + i, y + j, z + k], cloud = nebulaIn(cell);
    if (cloud) all.push({ cell, cloud });
  }
  return all;
};

describe('the imagined nebulae', () => {
  const all = found();

  it('turn up now and then, well apart, and never near what is known or placed by hand', () => {
    expect(all.length).toBeGreaterThan(10);
    const fromCentre = (position: typeof sun.position) => scale(displacement(milkyWay.position, position), 1 / LIGHT_YEAR);
    const own = handcrafted.places().filter((place) => place.nebula || place.wind);
    for (const { cell, cloud } of all) {
      expect(nebulaIn(cell)).toEqual(cloud);
      expect(length(sub(cloud.at, fromCentre(sun.position)))).toBeGreaterThanOrEqual(NEBULAE.unknown);
      for (const place of own) expect(length(sub(cloud.at, fromCentre(place.position)))).toBeGreaterThanOrEqual(NEBULAE.clear);
      for (const other of all) if (other.cell !== cell) expect(length(sub(cloud.at, other.cloud.at))).toBeGreaterThanOrEqual(2 * NEBULAE.range);
    }
  });

  it('are drawn within their bounds and sizes', () => {
    for (const { cloud } of all) {
      const { shape } = nebulaShape(cloud.rolled, 1), [from, to] = NEBULA.ranges.size;
      expect(shape.size).toBeGreaterThanOrEqual(from);
      expect(shape.size).toBeLessThanOrEqual(to);
      expect(shape.numbers.flat().every(Number.isFinite)).toBe(true);
    }
  });

  it('never make the two lobes thin, whatever they roll', () => {
    for (let spread = 0; spread <= 1; spread += 0.125) {
      const { shape } = nebulaShape({ id: 'two-lobes', about: '', values: { size: 0.4, spread } as never }, 1);
      // The radius at each latitude, as far aside and as far along the axis.
      const points = [...shape.numbers[0], ...shape.numbers[1]].map((radius, i) => [radius * Math.cos((i * Math.PI) / 14), radius * Math.sin((i * Math.PI) / 14)]);
      const [aside, along] = [0, 1].map((part) => Math.max(...points.map((point) => point[part])));
      expect(2 * aside).toBeGreaterThan(0.95 * along);
    }
  });

  it.each(Object.keys(NEBULA.variants))('are stood beside by rare=%s, saved, and fade in from nothing', async (id) => {
    const start = () => new Voyage(new Space(cells, undefined, fixedHomes), viewFromShot(shots.earth), earth);
    const voyage = start();
    const place = voyage.standBesideImagined(findRare(id), (one) => ({
      position: scale(one.arrival.way!, one.arrival.distance), forward: scale(one.arrival.way!, -1),
      right: [1, 0, 0], up: [0, 1, 0], fov: 50,
    })) as Nebulous;
    await voyage.settle();
    voyage.step(still, 1 / 60);
    expect(voyage.places).toContain(place);
    expect(place.origin).toBe('imagined');
    expect(place.about).toBe(NEBULA.variants[id as keyof typeof NEBULA.variants].about);

    const next = start(), spot = readSpot(writeSpot(voyage.spot))!;
    expect(spot.near).toBe(place.name);
    expect(next.restore(spot)).toBe(true);
    expect(next.near.name).toBe(place.name);

    // Where it becomes a place, on a screen of 2160 lines, neither cloud nor point shows.
    const way = place.arrival.way!, edge = rebase(move(place.position, scale(way, 0.999 * NEBULAE.range * LIGHT_YEAR)));
    const lens: PixelLens = { scale: [0.83, 0.47], size: [3840, 2160], density: 1 };
    expect(nebulaShare(place, edge, (2 * 0.47) / 2160)).toBeLessThan(0.01);
    const [point] = visibleBodies([place], { position: edge, forward: scale(way, -1), right: [1, 0, 0], up: [0, 1, 0], fov: 50 }, lens);
    expect(Math.max(0, ...(point?.light ?? []))).toBeLessThan(0.001);
  }, 120000);
});
