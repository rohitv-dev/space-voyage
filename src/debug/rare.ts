/** Finds the first imagined object near the start with a given roll (world/blueprints.ts), for the address option rare=. */
import type { Imagined } from '../game/Voyage';
import { displacement } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { scale, type Vec3 } from '../space/vec3';
import { GALAXY_HOLE, LONE_HOLE, NEBULA, PAIRED_STARS, RING_GALAXY, YOUNG_DISC } from '../world/blueprints';
import { fillCells, STRIDE, type Found } from '../world/cells';
import { cook } from '../world/cells.worker';
import type { GalaxyShape } from '../world/galaxyShape';
import { milkyWay, sun } from '../world/handcrafted';
import { holeOf } from '../world/holes';
import { homeKey, milkyWayHome } from '../world/home';
import { galaxyAxis, galaxyShape } from '../world/imagined';
import { ringCodeOf, ringIdOf } from '../world/imaginedRings';
import { youngRoll } from '../world/imaginedDiscs';
import { pairRoll } from '../world/imaginedPairs';
import { loneIn, loneRoll, SMALL_HOLES } from '../world/imaginedHoles';
import { NEBULAE, nebulaIn } from '../world/imaginedNebulae';
import { galaxyRecipe, starRecipe } from '../world/space';
import type { Place } from '../world/types';

/** How many cells out to look. Far more than the rarest needs. */
const OUT = 40;

/** Cells ring by ring round one, in a set order. */
function* rings([x, y, z]: Vec3): Generator<Vec3[]> {
  for (let r = 0; r <= OUT; r++) {
    const ring: Vec3[] = [];
    for (let i = -r; i <= r; i++) {
      for (let j = -r; j <= r; j++) {
        for (let k = -r; k <= r; k++) if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) === r) ring.push([x + i, y + j, z + k]);
      }
    }
    yield ring;
  }
}

/** The first imagined galaxy that will do. Their cells are measured from the Milky Way, in megaparsecs. */
function galaxyWhere(will: (key: string, values: Float32Array) => boolean): Found | undefined {
  const source = cook(galaxyRecipe), level = 1, size = source.sizes[level];
  for (const ring of rings([0, 0, 0])) {
    for (const [x, y, z] of ring) {
      const data = fillCells(source, [{ level, x, y, z }]);
      for (let index = 0; index < source.capacity; index++) {
        const values = data.slice(index * STRIDE, (index + 1) * STRIDE);
        if (!values[3]) break;
        const key = homeKey({ from: 'cells', level, x, y, z, index });
        if (!will(key, values)) continue;
        const at: Vec3 = [(x + values[0]) * size, (y + values[1]) * size, (z + values[2]) * size];
        return { id: { from: 'cells', level, x, y, z, index }, at, reach: size, values, offset: at, distance: Math.hypot(...at) };
      }
    }
  }
  return undefined;
}

/** An imagined galaxy whose central hole rolled this. */
function galaxyWith(id: string): Imagined | undefined {
  const galaxy = galaxyWhere((key, values) => {
    const [, , , , radius, height, turn, own] = values, axis = galaxyAxis(height, turn);
    // Only what the hole maker reads of an imagined one, so that no frames are made for those passed by.
    const shape = { radius: radius * MEGAPARSEC, axis, galaxy: galaxyShape(own, axis) } as Place & { galaxy: GalaxyShape };
    return holeOf(key, shape)?.rare === id;
  });
  return galaxy && { galaxy };
}

/** An imagined ring galaxy of this variant. */
function ringWith(id: string): Imagined | undefined {
  const galaxy = galaxyWhere((_, values) => {
    const code = ringCodeOf(values[7]);
    return code !== undefined && ringIdOf(code) === id;
  });
  return galaxy && { galaxy, itself: true };
}

/** A lone hole of the Milky Way near the Sun with this roll. taken: whether a real star stands there. */
function loneWith(id: string, taken: (at: Vec3) => boolean): Imagined | undefined {
  const from = scale(displacement(milkyWay.position, sun.position), 1 / LIGHT_YEAR);
  for (const ring of rings(from.map((n) => Math.floor(n / SMALL_HOLES.lone.cell)) as unknown as Vec3)) {
    for (const cell of ring) {
      const lone = loneIn(milkyWayHome, cell);
      if (lone && loneRoll(milkyWayHome, cell, lone.solarMasses)?.id === id && !taken(lone.at)) return { home: milkyWayHome, cell };
    }
  }
  return undefined;
}

/** An imagined nebula near the Sun of this variant. */
function nebulaWith(id: string): Imagined | undefined {
  const from = scale(displacement(milkyWay.position, sun.position), 1 / LIGHT_YEAR);
  for (const ring of rings(from.map((n) => Math.floor(n / NEBULAE.cell)) as unknown as Vec3)) {
    for (const cell of ring) if (nebulaIn(cell)?.rolled.id === id) return { nebula: cell };
  }
  return undefined;
}

/** An imagined star of the Milky Way with this roll, some way off from the Sun towards the centre. */
function starWith(id: string, rolled: (star: Found) => string | undefined): Imagined | undefined {
  const source = cook(starRecipe), level = 2, size = source.sizes[level];
  // Beyond where a disc or a pair would be known.
  const from = scale(displacement(milkyWay.position, sun.position), (1 - 1000 / 26670) / LIGHT_YEAR);
  for (const ring of rings(from.map((n) => Math.floor(n / size)) as unknown as Vec3)) {
    for (const [x, y, z] of ring) {
      const data = fillCells(source, [{ level, x, y, z }]);
      for (let index = 0; index < source.capacity; index++) {
        const values = data.slice(index * STRIDE, (index + 1) * STRIDE);
        if (!values[3]) break;
        const at: Vec3 = [(x + values[0]) * size, (y + values[1]) * size, (z + values[2]) * size];
        const star: Found = { id: { from: 'cells', level, x, y, z, index }, at, reach: size, values, offset: at, distance: Math.hypot(...at) };
        if (rolled(star) === id) return { star };
      }
    }
  }
  return undefined;
}

/** Each blueprint's variants and how to find one. A new blueprint adds a line. */
const FINDERS = [
  { blueprint: GALAXY_HOLE, find: galaxyWith },
  { blueprint: LONE_HOLE, find: loneWith },
  { blueprint: RING_GALAXY, find: ringWith },
  { blueprint: NEBULA, find: nebulaWith },
  { blueprint: YOUNG_DISC, find: (id: string) => starWith(id, (star) => youngRoll(milkyWayHome, star)?.id) },
  { blueprint: PAIRED_STARS, find: (id: string) => starWith(id, (star) => pairRoll(milkyWayHome, star)?.id) },
] as const;

export const RARE_IDS: readonly string[] = FINDERS.flatMap(({ blueprint }) => Object.keys(blueprint.variants));

export function findRare(id: string, taken: (at: Vec3) => boolean = () => false): Imagined {
  const found = FINDERS.find(({ blueprint }) => id in blueprint.variants)?.find(id, taken);
  if (!found) throw new Error(`Found no rare "${id}" near the start`);
  return found;
}
