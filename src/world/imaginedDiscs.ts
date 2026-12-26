/**
 * Imagined young stars with discs (YOUNG_DISC in blueprints.ts): a few of the imagined stars in the discs of galaxies,
 * the same ones for every player. Drawn as PDS 70's disc is (form 'dustdisc'), in the manner of HL Tau and TW Hydrae
 * (ESO/ALMA) and PDS 70 (ESO). Such a star has no other planets than one that may be forming, and no black hole
 * beside it. All numbers chosen.
 */
import { createFrame, displacement } from '../space/frames';
import { AU, KM, LIGHT_YEAR, SOLAR_RADIUS } from '../space/units';
import { add, scale, type Vec3 } from '../space/vec3';
import { roll, YOUNG_DISC, type Rolled } from './blueprints';
import type { Found } from './cells';
import { sidesOf } from './directions';
import { handcrafted, milkyWay, sun } from './handcrafted';
import { axesOf, type Home } from './home';
import { starRadius } from './imagined';
import { hasCompanion, starSeed } from './imaginedHoles';
import { NEBULAE, nebulaIn } from './imaginedNebulae';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import { partsOf } from './starCells';
import type { Nebulous, Place } from './types';

export const YOUNG = {
  /** Light-years from the Sun within which there is none: a disc there would be known. */
  unknown: 500,
  /** Light-years at least from a galaxy's middle. */
  core: 100,
  /** In Suns' radii: larger stars are not the young ones that such discs are seen round. */
  widest: 2.5,
  /**
   * Light-years at least from a cloud placed by hand, and more for a large one (NEBULAE.shown): both are drawn by the
   * same layer, so none may be where a cloud shows.
   */
  clear: 20,
  /** How far above the disc a flight to it comes to rest, in radians, and how far off, in the disc's units. */
  elevation: 0.65,
  distance: 4,
} as const;

export type DiscRoll = Rolled<keyof typeof YOUNG_DISC.ranges, keyof typeof YOUNG_DISC.variants>;

const JUPITER = 7.1492e7;
/** In Jupiter's radii. */
const FORMING = 1.6;

const apart = ([a, b, c]: Vec3, [x, y, z]: Vec3) => Math.hypot(a - x, b - y, c - z);

/** Whether a spot of a galaxy, in light-years from its centre, is known from the Sun or in sight of a cloud. */
export function taken(at: Vec3, galaxy = milkyWay.position): boolean {
  const fromCentre = (position: typeof sun.position) => scale(displacement(galaxy, position), 1 / LIGHT_YEAR);
  if (apart(at, fromCentre(sun.position)) < YOUNG.unknown) return true;
  // Imagined nebulae are only in the Milky Way. One shows while it is in range, and a little beyond.
  if (galaxy === milkyWay.position) {
    const { cell, range } = NEBULAE, [x, y, z] = at.map((n) => Math.floor(n / cell));
    for (let i = x - 2; i <= x + 2; i++) for (let j = y - 2; j <= y + 2; j++) for (let k = z - 2; k <= z + 2; k++) {
      const cloud = nebulaIn([i, j, k]);
      if (cloud && apart(at, cloud.at) < 1.15 * range) return true;
    }
  }
  return handcrafted.places().some(({ position, nebula, wind }) => {
    const size = nebula?.size ?? wind?.cloud.half;
    return size !== undefined && apart(at, fromCentre(position)) < Math.max(YOUNG.clear, NEBULAE.shown * size);
  });
}

/** What the imagined star found rolls, if it is young and has a disc. home: whose star it is. */
export function youngRoll(home: Home, { id, at, values }: Pick<Found, 'id' | 'at' | 'values'>): DiscRoll | undefined {
  const { galaxy } = home.place;
  if (id.from !== 'cells' || !galaxy) return undefined;
  const rolled = roll(YOUNG_DISC, `y:${id.of ?? ''}:${id.level},${id.x},${id.y},${id.z},${id.index}`, 1);
  if (!rolled || hasCompanion(starSeed(id)) || starRadius(values) > YOUNG.widest * SOLAR_RADIUS) return undefined;
  // Young stars are born in the thin of a disc, not in the old middle.
  const { flat, middle } = partsOf(galaxy, axesOf(home.place))(at);
  if (flat <= middle || Math.hypot(...at) < YOUNG.core) return undefined;
  return taken(at, home.place.position) ? undefined : rolled;
}

/**
 * Each kind's colour, so that they are told apart: the light the dust sends on near the star, and what that is times far
 * out. Amber as ALMA's pictures of HL Tau are drawn, pale blue as TW Hydrae's scattered light, deep red for PDS 70.
 */
const DUST = {
  'ringed-disc': { starlight: [1, 0.46, 0.13], outer: [1, 0.86, 0.72] },
  'wide-gap': { starlight: [0.42, 0.6, 0.9], outer: [0.75, 0.82, 1] },
  'forming-planet': { starlight: [1, 0.26, 0.1], outer: [0.9, 0.75, 0.7] },
} as const;

/** What each variant is drawn with. planet: where one is forming, in the disc's plane and units. */
export function discShape({ id, values }: DiscRoll, seed: number): { shape: NebulaShape; planet?: readonly [number, number] } {
  const { size, gap, rings, orbit, angle } = values;
  const unit = size * AU;
  const planet = id === 'forming-planet'
    ? [orbit * Math.cos(2 * Math.PI * angle), orbit * Math.sin(2 * Math.PI * angle)] as const : undefined;
  const ringed = id === 'ringed-disc';
  const { starlight, outer } = DUST[id];
  return {
    planet,
    shape: {
      form: 'dustdisc', size: unit / LIGHT_YEAR, bound: 1.3, seed,
      // As PDS_DISC (pds70.ts). A ringed one has next to no wide gap, and rings cut into it: how close, in radians a unit.
      numbers: [
        ringed ? [0.03, 0.2, 0.2, 1.15] : [0.03, 0.11, gap, 1.15],
        ringed ? [0.45, 0.8, 0.075, 1.8] : [gap + 0.12, 0.925, 0.075, 2.2],
        [2, 0, 0, ringed ? 2 * Math.PI * rings : 0],
        planet ? [...planet, (3 * AU) / unit, 1.1] : [0, 0, 0, 0],
      ],
      // The last three: a forming planet's own disc and glow, and the soft light round the star.
      tints: [starlight, outer, [1.6, 1.1, 0.8], [2.4, 1.5, 1.1], [1, 0.6, 0.3]],
      halo: { radius: 0.5, light: 0.008, core: 0.022, shine: 0.45 },
      // No point from afar: the star is its own.
      far: { colour: [1, 0.78, 0.55], luminosity: 0, reach: 1 },
    },
  };
}

/** The star as it is with its disc, and the disc and any planet as places. star: as starPlace makes it. */
export function youngDisc(star: Place, rolled: DiscRoll, seed: number): { star: Place; within: Place[] } {
  const { shape, planet } = discShape(rolled, seed % 100000);
  const { tilt, turn } = rolled.values;
  const height = 2 * tilt - 1, flat = Math.sqrt(1 - height * height);
  const axis: Vec3 = [flat * Math.cos(2 * Math.PI * turn), height, flat * Math.sin(2 * Math.PI * turn)];
  const nebula = setNebula(shape, axis), [x, , z] = nebula.axes;
  const radius = nebulaRadius(shape), { elevation, distance } = YOUNG;
  const way = add(scale(sidesOf(axis)[0], Math.cos(elevation)), scale(axis, Math.sin(elevation)));
  const young: Place = {
    ...star, axis, about: rolled.about,
    // Far enough to see the whole disc. In radii of the star.
    arrival: { distance: (distance * radius) / star.radius, elevation, way },
  };
  const disc: Nebulous = {
    name: `${star.name}'s disc`, origin: 'imagined', position: star.position, radius, closest: 0, axis, nebula,
    arrival: { distance, elevation, way }, about: rolled.about,
    // The star is what is picked and listed.
    speaksWithin: 12 * radius, picksWithin: 1, listedWithin: 0,
  };
  if (!planet) return { star: young, within: [disc] };
  // In sizes, as the disc's lengths, then in au, the system frame's unit.
  const offset = scale(add(scale(x, planet[0]), scale(z, planet[1])), (shape.size * LIGHT_YEAR) / AU);
  const forming: Place = {
    name: `${star.name} b`, origin: 'imagined', axis, radius: FORMING * JUPITER, closest: 1.3,
    position: { frame: createFrame('local', KM, 1e12, { frame: star.position.frame.parent!, offset }), offset: [0, 0, 0] },
    arrival: { distance: 5, elevation: 0.15 }, speaksWithin: 3 * AU, picksWithin: 100 * AU,
    about: 'Imagined: a planet still gathering gas in a young star’s disc.',
    body: { kind: 'gas', colour: [0.62, 0.34, 0.24], seed: seed % 1000, sun: star.position },
  };
  return { star: young, within: [disc, forming] };
}
