import { describe, expect, it } from 'vitest';
import { nearestSite, rbh1Site, sitesOf } from '../src/render/bare/site';
import { seeGalaxy } from '../src/render/galaxy/seen';
import { shapeUniforms } from '../src/render/galaxy/shapeUniforms';
import type { Visited } from '../src/render/Layer';
import type { Position } from '../src/space/frames';
import { PORTRAITS } from '../src/world/catalogue/portraits';
import type { GalaxyShape } from '../src/world/galaxyShape';
import { milkyWay, universe } from '../src/world/handcrafted';
import { holeOf, holePlace } from '../src/world/holes';
import { homeOf } from '../src/world/home';
import { rbh1 } from '../src/world/runaway';
import type { Place } from '../src/world/types';

type Galaxy = Place & { readonly galaxy: GalaxyShape };

const round: GalaxyShape = { seed: 3, arms: 0, pitch: 0.3, turn: 0, disc: 0.2, thickness: 0.3, bulge: 0.2, bar: 0 };
const galaxy = (shape: GalaxyShape, x = 3000): Galaxy =>
  ({ name: 'x', origin: 'imagined', position: { frame: universe, offset: [x, 0, 0] }, radius: 5e20, closest: 1, galaxy: shape, arrival: { distance: 3, elevation: 0.3 } });

/** A visit of a galaxy with a hole of this many Suns, x megaparsecs along. */
function visit(key: string, x: number, solarMasses: number): Visited {
  const place = galaxy(round, x), id = { from: 'catalogue', key } as const;
  const hole = holeOf('g:NGC0224', place)!;
  return {
    place, kind: 'galaxy', share: 1, found: { id } as Visited['found'],
    hole: holePlace(place, { ...hole, blackHole: { ...hole.blackHole, solarMasses } }), stars: homeOf(place, id),
  };
}

/** So many horizon radii of a place from it, along x. */
const off = ({ position, radius }: Place, radii: number): Position =>
  ({ frame: position.frame, offset: [position.offset[0] + (radii * radius) / position.frame.unit, position.offset[1], position.offset[2]] });

describe('the sites of bare black holes', () => {
  it('chooses the nearest in its own horizon radii, and none far from all', () => {
    expect(nearestSite(sitesOf([]), off(rbh1, 100), 200000)!.site).toBe(rbh1Site);
    expect(nearestSite(sitesOf([]), off(rbh1, 300000), 200000)).toBeUndefined();
    const small = visit('a', 1, 1e6), large = visit('b', 1, 1e8);
    // Both at one spot, the larger hole is the fewer radii away. A few light-years apart, each wins beside its own.
    const sites = sitesOf([small, large]);
    expect(nearestSite(sites, off(small.hole!, 50), 200000)!.site.hole).toBe(large.hole);
    const apart = visit('c', 1.000001, 1e8), both = sitesOf([small, apart]);
    expect(nearestSite(both, off(small.hole!, 50), 1e12)!.site.key).toBe('g:a');
    expect(nearestSite(both, off(apart.hole!, 50), 1e12)!.site.key).toBe('g:c');
  });

  it('knows a galaxy visited again by its key, and takes its new place', () => {
    const first = visit('a', 1, 1e8), again = visit('a', 1, 1e8);
    const [, one] = sitesOf([first]), [, two] = sitesOf([again]);
    expect(two.key).toBe(one.key);
    expect(two.hole).toBe(again.hole);
    expect(two.hole).not.toBe(first.hole);
    expect(two.galaxy).toBe(again.place);
    expect(two.trail).toBe(false);
  });
});

describe('a galaxy seen from within', () => {
  // What GalaxyLayer set before it shared the rules.
  const cases: [string, Galaxy, Record<'brightness' | 'eye' | 'givesWay' | 'gx' | 'gw' | 'bw' | 'tw', number>][] = [
    ['the Milky Way', milkyWay as Galaxy, { brightness: 0.3401030096452476, eye: 0.3, givesWay: 0.004, gx: 1, gw: 0, bw: 1, tw: 0 }],
    ['a round one', galaxy(round), { brightness: 0.04651899034251669, eye: 0.3, givesWay: 0.004, gx: 1, gw: 0, bw: 1, tw: 0 }],
    ['one with a halo (Andromeda)', galaxy(PORTRAITS[2].shape), {
      brightness: 0.05005166370963211, eye: 0.3, givesWay: 0.004, gx: 0.06065576587070096, gw: 0.1016394146767524, bw: 2.967211706464952, tw: 0,
    }],
    ['a shrunk one with a companion', galaxy({ ...PORTRAITS[3].shape, companion: {
      at: [0.5, 0, 0.3], size: 0.11, ownSize: 0.11, toward: [1, 0, 0], side: [0, 0, 1], light: 2.8, dust: 1.5,
    } }), { brightness: 0.278884467909103, eye: 0.5, givesWay: 0.011111111111111112, gx: 1, gw: 0.4, bw: 1, tw: 1.5353982368398917 }],
  ];
  for (const [name, place, old] of cases) it(`shows ${name} as before`, () => {
    const shape = shapeUniforms(), seen = seeGalaxy(shape, place, [0.3, 0.01, 0.2], [], place.position, 0.004);
    const { glow, bendZ, toward } = shape.inputs;
    const now = {
      brightness: seen.brightness, eye: seen.eye[0], givesWay: seen.givesWay,
      gx: glow.value.x, gw: glow.value.w, bw: bendZ.value.w, tw: toward.value.w,
    };
    for (const key of Object.keys(old) as (keyof typeof old)[]) expect(now[key], key).toBeCloseTo(old[key], 6);
  });

  it('can be seen from its very middle', () => {
    const place = galaxy(PORTRAITS[2].shape);
    const seen = seeGalaxy(shapeUniforms(), place, [0, 0, 0], [], place.position, 0.004);
    expect(seen.brightness).toBeGreaterThan(0);
    expect(seen.eye).toEqual([0, 0, 0]);
  });
});
