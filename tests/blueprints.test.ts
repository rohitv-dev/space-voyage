import { describe, expect, it } from 'vitest';
import { findRare, RARE_IDS } from '../src/debug/rare';
import { shots, viewFromShot } from '../src/debug/shots';
import { Voyage } from '../src/game/Voyage';
import { discsOf } from '../src/render/blackhole/BlackHoleLayer';
import { dot } from '../src/space/vec3';
import { placeGalaxy } from '../src/render/cells/web.wgsl';
import { seededRandom } from '../src/world/random';
import { CHANCE, GALAXY_HOLE, LONE_HOLE, NEBULA, PAIRED_STARS, RING_GALAXY, roll, YOUNG_DISC, type Blueprint } from '../src/world/blueprints';
import { VOLUME_FROM } from '../src/world/galaxyShape';
import { galaxyShape } from '../src/world/imagined';
import { RING_CODE, RING_IDS, RING_STEPS, ringCodeOf, ringIdOf, ringShape, ringValues } from '../src/world/imaginedRings';
import { measure } from './measure';
import { ringSlot, ringSprite, volumePicture } from './volumeModel';
import { RealGalaxies } from '../src/world/catalogue/galaxies';
import type { GalaxyShape } from '../src/world/galaxyShape';
import { earth } from '../src/world/handcrafted';
import { holeOf } from '../src/world/holes';
import { fixedHomes } from '../src/world/home';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { cells, loadGalaxies } from './setup';

const MANY = 60000;

function correlation(a: readonly number[], b: readonly number[]): number {
  const centred = (v: readonly number[]) => { const mean = v.reduce((s, x) => s + x, 0) / v.length; return v.map((x) => x - mean); };
  const p = centred(a), q = centred(b), sum = (u: number[], v: number[]) => u.reduce((s, x, i) => s + x * v[i], 0);
  return sum(p, q) / Math.sqrt(sum(p, p) * sum(q, q));
}

describe('blueprints', () => {
  it('roll unusual ones in the shares planned, always the same, with every value in its range', () => {
    for (const blueprint of [GALAXY_HOLE, LONE_HOLE, RING_GALAXY, NEBULA, YOUNG_DISC, PAIRED_STARS] as Blueprint<string>[]) {
      const count = { unusual: 0, striking: 0 };
      for (let i = 0; i < MANY; i++) {
        const given = blueprint === GALAXY_HOLE ? 10 ** (5 + (i % 7)) : 5 + (i % 16);
        const rolled = roll(blueprint, `c:${i}`, given);
        if (!rolled) continue;
        const { rarity, sets } = blueprint.variants[rolled.id];
        count[rarity]++;
        for (const [name, value] of Object.entries(rolled.values)) {
          const [from, to] = sets[name] && !blueprint.links[name] ? sets[name]! : blueprint.ranges[name];
          expect(value).toBeGreaterThanOrEqual(from);
          expect(value).toBeLessThanOrEqual(to);
        }
        expect(roll(blueprint, `c:${i}`, given)).toEqual(rolled);
      }
      expect(count.unusual / MANY / CHANCE.unusual).toBeCloseTo(1, 0.9);
      const striking = Object.values(blueprint.variants).some((one) => one.rarity === 'striking');
      expect(count.striking / MANY / CHANCE.striking).toBeCloseTo(striking ? 1 : 0, 0);
    }
  });

  it('leave usual galaxies as they were, and never touch real ones', () => {
    const real = new RealGalaxies(loadGalaxies());
    const galaxy = real.place('NGC4486') as Place & { galaxy: GalaxyShape };
    for (let i = 0; i < 2000; i++) {
      const imagined = `c:0,${i},0,0,0`;
      if (!roll(GALAXY_HOLE, imagined, 1e8)) expect(holeOf(imagined, galaxy)).toEqual(holeOf(imagined, galaxy, false));
      const key = `g:NGC${i}`;
      expect(holeOf(key, galaxy)).toEqual(holeOf(key, galaxy, false));
    }
  });

  it('make the same galaxies ring galaxies far off as close by, and no real ones', () => {
    const count: Record<string, number> = {};
    const random = seededRandom(1);
    for (let i = 0; i < MANY; i++) {
      const own = Math.fround(random() * 0.99);
      const code = ringCodeOf(own);
      expect(ringSlot(own)).toBe(code);
      if (code === undefined) continue;
      const id = ringIdOf(code);
      count[id] = (count[id] ?? 0) + 1;
      expect(galaxyShape(own).wheel).toEqual(ringShape(code).wheel);
    }
    const shares = RING_IDS.map((id) => (count[id] ?? 0) / MANY / CHANCE[RING_GALAXY.variants[id].rarity]);
    for (const share of shares) expect(share).toBeCloseTo(0.5, 0);
    const shader = placeGalaxy as unknown as { code?: string; functionNode?: { code: string } }, code = (shader.functionNode ?? shader).code;
    expect(code).toContain('if (rings > 0.5) { own = ringOwn(two.w); }');
  });

  it('keep every ring galaxy within what its shader draws', () => {
    for (let code = RING_CODE; code < RING_CODE + RING_IDS.length * RING_STEPS; code++) {
      const values = ringValues(code), { wheel } = ringShape(code);
      for (const [name, [from, to]] of Object.entries(RING_GALAXY.ranges)) {
        expect(values[name as keyof typeof values]).toBeGreaterThanOrEqual(from);
        expect(values[name as keyof typeof values]).toBeLessThanOrEqual(to);
      }
      for (const hoop of wheel!.hoops) {
        expect(Math.hypot(...(hoop.at ?? [0, 0])) + hoop.radius + hoop.outer).toBeLessThan(1.2);
        expect(hoop.radius - hoop.inner).toBeGreaterThan(0);
        expect(Math.hypot(...(hoop.uneven ?? [0, 0]))).toBeLessThan(1);
      }
    }
  });

  it.each(RING_IDS)('look far off as close by: %s', (id) => {
    for (const look of [0, 5]) {
      const code = RING_CODE + RING_IDS.indexOf(id) * RING_STEPS + look, shape = ringShape(code, 7);
      for (const face of [1, 0.6, 0.3]) {
        const volume = (x: number, y: number) => volumePicture(shape, face, 18, x, y);
        const want = measure(volume, 44);
        for (const radius of [VOLUME_FROM[0], VOLUME_FROM[1]]) {
          const small = measure((x, y) => ringSprite(shape, face, radius, x, y), 44), at = `${id} ${look}, facing ${face}, ${radius} px`;
          expect(Math.abs(small.half / want.half - 1), `${at}: half-light radius`).toBeLessThan(0.2);
          expect(Math.abs(small.flux / want.flux - 1), `${at}: all its light`).toBeLessThan(0.25);
          small.colour.forEach((c, i) => expect(Math.abs(c - want.colour[i]), `${at}: colour`).toBeLessThan(0.2));
        }
      }
    }
  }, 60000);

  it('lie the same way round far off as close by', () => {
    const shape = ringShape(RING_CODE + RING_IDS.indexOf('offset-ring') * RING_STEPS + 3, 7);
    for (const face of [1, 0.6, -0.6]) {
      const far: number[] = [], near: number[] = [];
      for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) {
        const x = (i - 11.5) / 10, y = (j - 11.5) / 10;
        // As volumePicture looks: the volume's x lies a quarter turn from the screen's right.
        far.push(ringSprite(shape, Math.abs(face), 65, x, y, Math.PI / 2, Math.sign(face))[2]);
        near.push(volumePicture(shape, face, 18, x, y)[2]);
      }
      expect(correlation(far, near), `facing ${face}`).toBeGreaterThan(0.8);
    }
  });

  it.each(RARE_IDS.filter((id) => !(RING_IDS as string[]).includes(id) && !(id in NEBULA.variants) && !(id in YOUNG_DISC.variants) && !(id in PAIRED_STARS.variants)))('finds one for rare=%s and starts beside it, to be drawn', async (id) => {
    const voyage = new Voyage(new Space(cells, undefined, fixedHomes), viewFromShot(shots.earth), earth);
    const place = voyage.standBesideImagined(findRare(id), () => viewFromShot(shots.earth));
    await voyage.settle();
    const disc = discsOf([], voyage.visited, voyage.places).find((one) => one.place === place)!;
    expect(disc.place.blackHole.bare).toBeFalsy();
    expect(place.origin).toBe('imagined');
    if (id === 'broad-disc' || id === 'great-disc-jet') expect(disc.place.blackHole.discOuter).toBeGreaterThanOrEqual(20);
    if (id === 'broad-disc') expect(disc.place.blackHole.temperature).toBeLessThan(0.5);
    // Wider than a usual disc on screen, and still within a 16:9 view.
    if (id === 'broad-disc' || id === 'great-disc-jet') {
      const across = disc.place.blackHole.discOuter / place.arrival.distance;
      expect(across).toBeGreaterThan(0.5);
      expect(across).toBeLessThan(0.82);
    }
    if (id === 'strong-jet' || id === 'great-disc-jet') expect(place.jet!.strength).toBeGreaterThanOrEqual(0.08);
    if (id === 'upright-disc') expect(dot(place.axis!, voyage.visited.find((one) => one.hole === place)!.place.axis!)).toBeCloseTo(0, 10);
  }, 120000);

  it.each(RING_IDS)('finds a ring galaxy for rare=%s and starts beside it', async (id) => {
    const voyage = new Voyage(new Space(cells, undefined, fixedHomes), viewFromShot(shots.earth), earth);
    const place = voyage.standBesideImagined(findRare(id), () => viewFromShot(shots.earth));
    await voyage.settle();
    expect(place.origin).toBe('imagined');
    expect(place.galaxy!.wheel).toBeDefined();
    expect(place.about).toBe(RING_GALAXY.variants[id].about);
  }, 120000);
});
