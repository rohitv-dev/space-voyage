/**
 * Imagined nebulae (NEBULA in blueprints.ts): here and there in the parts of the Milky Way that nobody has surveyed, one
 * to a cell of space at most, always in the same place. Drawn by the forms that the real ones have (render/nebula):
 * the hourglass, as MyCn18, as two cones with rings; the two wide lobes, as Mz 3 and Hubble 5, as two hollow
 * open-ended wings; the spiral, as
 * that round LL Pegasi, as shells that each grow by the gap to the next once round. All numbers chosen.
 */
import { createFrame, displacement, move } from '../space/frames';
import { KM, LIGHT_YEAR } from '../space/units';
import { add, normalize, scale, type Vec3 } from '../space/vec3';
import { NEBULA, roll, type Rolled } from './blueprints';
import { luminosityOf, FADE_OUT } from './brightness';
import { sidesOf } from './directions';
import { crowdNearSun, handcrafted, milkyWay, milkyWayAxes, sagittariusA, sun, surveys } from './handcrafted';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import { mixSeed, seededRandom, shortCode } from './random';
import { crowdOf, partsOf } from './starCells';
import { gapsFor, inGap } from './surveys';
import type { Nebulous } from './types';
import type { Tint } from './wind';
import { WORLD_SEED } from './seed';

export const NEBULAE = {
  /** Light-years along a cell. */
  cell: 512,
  /** Where in its cell one lies, along each side, as shares: so that two never stand close. */
  inner: [0.3, 0.7],
  /** Light-years within which one is one of the places. Further off than any of them shows, so that none pops in. */
  range: 640,
  /** Light-years from the Sun within which there is none: a nebula there would be known. */
  unknown: 3000,
  /** Light-years at least from what is placed by hand and shares the nebula's pictures. */
  clear: 800,
  /** And from so many of its sizes: a cloud shows from that far, and only one can be drawn. */
  shown: 600,
} as const;

/** Where a cell's nebula is, and what it rolled. at: light-years from the galaxy's centre. */
export interface Cloud {
  readonly at: Vec3;
  readonly rolled: Rolled<keyof typeof NEBULA.ranges, keyof typeof NEBULA.variants>;
}

const AT = 0x6e61;
type Cell = readonly [number, number, number];

const fromCentre = (position: Parameters<typeof displacement>[1]) => scale(displacement(milkyWay.position, position), 1 / LIGHT_YEAR);
const apart = ([a, b, c]: Vec3, [x, y, z]: Vec3) => Math.hypot(a - x, b - y, c - z);

/** Whether it is too near a thing placed by hand. */
function crowded(at: Vec3): boolean {
  const { clear, unknown, shown } = NEBULAE;
  if (apart(at, fromCentre(sun.position)) < unknown || apart(at, fromCentre(sagittariusA.position)) < clear) return true;
  // A jet shows from further than a nebula or a pulsar's cloud.
  return handcrafted.places().some(({ position, nebula, wind, jet }) => {
    const keep = jet ? 4 * clear : nebula ? Math.max(clear, shown * nebula.size) : wind ? Math.max(clear, shown * wind.cloud.half) : 0;
    return keep > 0 && apart(at, fromCentre(position)) < keep;
  });
}

/** What a cell would have, were there no others. */
function candidate([x, y, z]: Cell): Cloud | undefined {
  const rolled = roll(NEBULA, `n:${x},${y},${z}`, 1);
  if (!rolled) return undefined;
  const { cell, inner: [from, to] } = NEBULAE;
  const random = seededRandom(mixSeed(WORLD_SEED, AT, x, y, z));
  const within = (n: number) => (n + from + (to - from) * random()) * cell;
  const at: Vec3 = [within(x), within(y), within(z)];
  // Only where there are stars for it to have come from.
  if (random() >= crowdOf(partsOf(milkyWay.galaxy, milkyWayAxes)(at), milkyWayAxes, crowdNearSun)) return undefined;
  if (inGap(gapsFor(surveys, 'stars', milkyWay.position), ...at) || crowded(at)) return undefined;
  return { at, rolled };
}

const rank = (cell: Cell) => mixSeed(AT + 1, ...cell);

/**
 * The nebula of a cell of the Milky Way's space, if there is one. None within twice the range of one that ranks higher,
 * so that two are never in range together: only one is kept, and they would take turns.
 */
export function nebulaIn(cell: Cell): Cloud | undefined {
  const own = candidate(cell);
  if (!own) return undefined;
  const least = 2 * NEBULAE.range, mine = rank(cell);
  // Those three cells off are always further than that.
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) {
    if (!i && !j && !k) continue;
    const near: Cell = [cell[0] + i, cell[1] + j, cell[2] + k], other = candidate(near);
    if (!other || apart(own.at, other.at) >= least) continue;
    const theirs = rank(near);
    // By the cell's name, should two rank the same.
    if (theirs > mine || (theirs === mine && near.join() > cell.join())) return undefined;
  }
  return own;
}

/** As a point from far off. It has faded to nothing where it stops being a place. */
const far = (colour: NebulaShape['far']['colour']): NebulaShape['far'] => ({ colour, luminosity: luminosityOf(-1), reach: NEBULAE.range / FADE_OUT[1] });

/** What each variant is drawn with, and how far off its axis, in degrees, a flight to it comes to rest. */
export function nebulaShape({ id, values }: Cloud['rolled'], seed: number): { shape: NebulaShape; view: number; distance: number } {
  const { size, waist, flare, rings, spread } = values;
  if (id === 'hourglass') {
    // As RED_RECTANGLE (redRectangle.ts), wider at the root than far out, so that the walls curve as cups, which end
    // at a rim (the last number) instead of running on as the arms of an X.
    return {
      view: 62, distance: 4.5,
      shape: {
        form: 'bicone', size, bound: 1.7, seed,
        numbers: [[1.1, 0.75 * flare, 0.95, 4], [0.014, 0.016, rings, 1.8], [waist, 2.4 * waist, 0.016, 3], [0.55, 0.05, 0.06, 0.95]],
        tints: [[0.62, 1, 0.82], [0.55, 0.9, 0.3], [0.9, 0.2, 0.08], [0.08, 0.04, 0.03], [0.5, 0.7, 0.5]],
        halo: { radius: 0.18, light: 0.12, core: 0.035, shine: 0.8 },
        far: far([0.75, 1, 0.75]),
      },
    };
  }
  if (id === 'two-lobes') {
    // The radius at 8 latitudes, between round lobes (as Mz 3) and broad ones (as Hubble 5): both as wide as they are long.
    const between = (round: number, broad: number) => round + (broad - round) * spread;
    const mix = (round: Tint, broad: Tint) => round.map((part, i) => between(part, broad[i])) as unknown as Tint;
    return {
      view: 72, distance: 4,
      shape: {
        form: 'wings', size, bound: 1.6, seed,
        // Then the wall's half-thickness, what it takes of the light, how lumpy it is and its brightness; then how far
        // towards the pole it is torn open, the light of the filaments, of the glow and of the knot in the middle.
        numbers: [
          [0.085, between(0.21, 0.23), between(0.43, 0.55), between(0.62, 0.8)],
          [between(0.78, 0.93), between(0.9, 0.95), between(0.975, 0.87), between(1, 0.8)],
          [0.022, 0.45, 0.17, 0.52], [0.91, 1.3, 0.22, 7],
        ],
        tints: [mix([0.9, 0.27, 0.12], [0.78, 0.43, 0.13]), [0.55, 0.45, 1], [0.14, 0.05, 0.03], mix([0.55, 0.3, 0.25], [0.35, 0.4, 0.55]), [0.08, 0.62, 0.55]],
        halo: { radius: 0.75, light: 0.09, core: 0.022, shine: 3 },
        far: far([0.75, 0.85, 1]),
      },
    };
  }
  // As APEP_SHELLS (apep.ts), but with no hole, and only a belt round the equator, so that seen nearly along the axis
  // the turns stand apart as thin arcs. The radii are a gap apart and each grows by the gap once round. The bound leaves out the wisps, which lie further out.
  const radii = [0.28, 0.48, 0.68, 0.88] as const, gap = 0.2;
  return {
    view: 14, distance: 4,
    shape: {
      form: 'shells', size, bound: 1.2, seed,
      numbers: [radii, [gap / radii[0], gap / radii[1], gap / radii[2], gap / radii[3]], [0, 0, 1, 2], [0.36, 0.4, 0, 0]],
      tints: [[0.9, 0.93, 1], [0.62, 0.72, 0.95], [0.5, 0.6, 0.85], [0.42, 0.5, 0.75], [0.5, 0.55, 0.75]],
      halo: { radius: 0.5, light: 0.04, core: 0.03, shine: 0.6 },
      far: far([0.85, 0.88, 1]),
    },
  };
}

/** A nebula as a place, with frames of its own. Make it only for one that is near. */
export function imaginedNebula(cell: Cell, { at, rolled }: Cloud): Nebulous {
  const seed = mixSeed(AT, ...cell);
  const { shape, view, distance } = nebulaShape(rolled, seed % 100000);
  const { tilt, turn } = rolled.values;
  const height = 2 * tilt - 1, flat = Math.sqrt(1 - height * height);
  const axis: Vec3 = [flat * Math.cos(2 * Math.PI * turn), height, flat * Math.sin(2 * Math.PI * turn)];
  const angle = (view * Math.PI) / 180;
  const way = normalize(add(scale(sidesOf(axis)[0], Math.sin(angle)), scale(axis, Math.cos(angle))));
  const system = createFrame('system', KM, 1e14, move(milkyWay.position, scale(at, LIGHT_YEAR)));
  const radius = nebulaRadius(shape);
  return {
    name: `Nebula ${shortCode(seed)}`, origin: 'imagined', position: { frame: system, offset: [0, 0, 0] }, radius, closest: 0, axis,
    nebula: setNebula(shape, axis), imaginedNebula: cell, arrival: { distance, elevation: Math.PI / 2 - angle, way },
    // Sets the pace only from near, so that one that comes into range does not brake the ship.
    speaksWithin: 12 * radius, picksWithin: NEBULAE.range * LIGHT_YEAR, listedWithin: NEBULAE.range * 0.5 * LIGHT_YEAR,
    about: rolled.about,
  };
}
