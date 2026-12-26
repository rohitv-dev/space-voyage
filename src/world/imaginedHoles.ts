/**
 * Imagined small black holes, made from lasting seeds, so that the same one is always in the same place: beside some
 * imagined stars, and alone and dark among them, in the parts of the Milky Way that nobody has surveyed and in other
 * galaxies.
 */
import { solveKepler } from '../physics/kepler';
import { horizonRadiusMetres, INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import { createFrame, move } from '../space/frames';
import { AU, KM, LIGHT_YEAR, SOLAR_RADIUS } from '../space/units';
import { add, cross, normalize, scale, type Vec3 } from '../space/vec3';
import { bareHole, PACE } from './blackHoles';
import { LONE_HOLE, roll } from './blueprints';
import type { Identity } from './cells';
import { FASTER } from './clock';
import { sidesOf } from './directions';
import { crowdNearSun, milkyWay, surveys } from './handcrafted';
import { axesOf, WORLD_SEED, type Home } from './home';
import { ORBITS, orbitTo, RADII, type Orbiting } from './orbiting';
import { mixSeed, seededRandom, shortCode } from './random';
import { SMALL_DISC_LOOK } from './smallHoles';
import { crowdOf, partsOf } from './starCells';
import { gapsFor, inGap } from './surveys';
import type { BlackHole, Place } from './types';

/** Every rarity, mass and distance of the imagined small holes. All chosen. */
export const SMALL_HOLES = {
  /** In Suns. */
  mass: [5, 20],
  pair: {
    /** Of the imagined stars that are visited, this share has a hole beside it, and this share of those a disc. */
    share: 1 / 150, disc: 0.5,
    /** Half the long axis of the orbit: with a disc in radii of the star, bare in au. round: a bare one's eccentricity at most. */
    close: [14, 30], wide: [0.5, 2], round: 0.4,
    /** Within so many of those half axes the star's label tells of the hole, and the system lists it. */
    told: 3,
  },
  lone: {
    /** About one is within this many light-years of an average spot in a disc, such as the Sun's. Fewer where stars are. */
    spacing: 100,
    /** Light-years along a cell, which holds one at most, with this chance at most. */
    cell: 128, most: 0.9,
    /** Light-years within which it is hinted at, and light-years a second under which one is slow enough to care. */
    hint: 5, slow: 2,
    /** And within this many of its horizon radii it is named, and sets the pace. */
    named: 1e6,
  },
} as const;

const PAIR = 0x7062, LONE = 0x6c68;
const YEAR = 365.25 * 86400;

const between = ([from, to]: readonly [number, number], share: number) => from + (to - from) * share;
const letters = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
/** Any way at all, from two numbers 0..1. */
const anyWay = (a: number, b: number): Vec3 => {
  const height = 2 * a - 1, flat = Math.sqrt(1 - height * height);
  return [flat * Math.cos(2 * Math.PI * b), height, flat * Math.sin(2 * Math.PI * b)];
};
/** Small, hot and thin, as Cygnus X-1's. */
const fed = (solarMasses: number): BlackHole => ({
  solarMasses, discInner: INNERMOST_STABLE_ORBIT, discOuter: 12, discThickness: 0.03, temperature: 0.85, brightness: 0.7,
  dopplerStrength: 2, timeScale: (PACE.times * solarMasses) / PACE.mass, galaxyLook: SMALL_DISC_LOOK,
});

/** The number that an imagined star's surroundings are made from. */
export const starSeed = (id: Extract<Identity, { from: 'cells' }>): number =>
  mixSeed(WORLD_SEED, id.level, id.x, id.y, id.z, id.index, ...letters(id.of ?? ''));

/** Whether an imagined star has a black hole beside it. seed: starSeed's. */
export const hasCompanion = (seed: number): boolean => seededRandom(mixSeed(seed, PAIR))() < SMALL_HOLES.pair.share;

/**
 * The hole beside an imagined star, if it has one, and the star as it then is. The star stands, so that it stays where
 * its sprite is, and the hole goes round it. star: as starPlace makes it, at the middle of its system. seed: starSeed's.
 */
export function companionOf(seed: number, star: Place): { star: Place; hole: Place } | undefined {
  const random = seededRandom(mixSeed(seed, PAIR));
  if (random() >= SMALL_HOLES.pair.share) return undefined;
  const { disc, close, wide, round: most, told } = SMALL_HOLES.pair;
  const fedIt = random() < disc, solarMasses = between(SMALL_HOLES.mass, random()), size = random();
  const metres = fedIt ? between(close, size) * star.radius : between(wide, size) * AU;
  const round = fedIt ? 0 : most * random();
  const normal = anyWay(random(), random()), phase = 2 * Math.PI * random();
  const [p] = sidesOf(normal), q = cross(normal, p);
  const system = star.position.frame.parent!;
  const starMass = Math.min(8, Math.max(0.2, (star.radius / SOLAR_RADIUS) ** 1.1));
  const rate = (2 * Math.PI * FASTER) / (YEAR * Math.sqrt((metres / AU) ** 3 / (starMass + solarMasses)));
  const blackHole = fedIt ? fed(solarMasses) : bareHole(solarMasses), radius = horizonRadiusMetres(solarMasses);
  // As Cygnus X-1 and Gaia BH1: the star behind, a little aside.
  const arrival = fedIt ? { distance: 30, elevation: 0.2, aside: 0.35 } : { distance: 16, elevation: 0.1, aside: 0.2 };
  // Written anew as the hole moves, so that a flight ends with the star where it should be.
  const way: [number, number, number] = [0, 0, 0];
  const path = (time: number): Vec3 => {
    const mean = phase + rate * time;
    const E = solveKepler(Math.atan2(Math.sin(mean), Math.cos(mean)), round);
    const offset = add(scale(p, (metres / system.unit) * (Math.cos(E) - round)), scale(q, (metres / system.unit) * Math.sqrt(1 - round * round) * Math.sin(E)));
    const s = scale(normalize(offset), -1);
    const behind = add(scale(s, Math.cos(arrival.aside)), scale(cross(normal, s), Math.sin(arrival.aside)));
    [way[0], way[1], way[2]] = add(scale(behind, -Math.cos(arrival.elevation)), scale(normal, Math.sin(arrival.elevation)));
    return offset;
  };
  const taken = Math.max(RADII * radius, 3 * rate * metres);
  const orbit: Orbiting = { at: [0, 0, 0], path, within: taken, goalWithin: ORBITS * metres, leaveWithin: taken };
  orbitTo(orbit, 0);
  const about = `Imagined: a black hole of ${Math.round(solarMasses)} Suns circles this star.`;
  const beside: Place = { ...star, about, aboutWithin: told * metres };
  const hole: Place = {
    name: `${star.name}'s black hole`, origin: 'imagined', position: { frame: system, offset: orbit.at }, radius, closest: 1.6,
    axis: normal, orbit, faster: FASTER, blackHole, companion: beside, speaksWithin: 2 * metres, listedWithin: told * metres,
    arrival: { distance: arrival.distance, elevation: arrival.elevation, way },
    about: `Imagined: a small black hole, ${fedIt ? 'fed by the star that it circles' : 'dark, that circles a star'}.`,
  };
  return { star: beside, hole };
}

export interface Lone {
  /** Light-years from the home's centre. */
  readonly at: Vec3;
  readonly solarMasses: number;
}

/** The lone hole of a cell of a home's space, if there is one. */
export function loneIn(home: Home, [x, y, z]: readonly [number, number, number]): Lone | undefined {
  const { galaxy } = home.place;
  if (home.recipe.kind !== 'stars' || !galaxy) return undefined;
  const random = seededRandom(mixSeed(WORLD_SEED, LONE, x, y, z, ...letters(home.key)));
  const { cell, spacing, most } = SMALL_HOLES.lone;
  const chance = random();
  const at: Vec3 = [(x + random()) * cell, (y + random()) * cell, (z + random()) * cell];
  const axes = axesOf(home.place);
  const expected = cell ** 3 / ((4 / 3) * Math.PI * spacing ** 3);
  if (chance >= Math.min(most, expected * crowdOf(partsOf(galaxy, axes)(at), axes, crowdNearSun))) return undefined;
  // The surveys of stars are all of the Milky Way.
  if (home.place === milkyWay && inGap(gapsFor(surveys, 'stars', milkyWay.position), ...at)) return undefined;
  return { at, solarMasses: between(SMALL_HOLES.mass, random()) };
}

/** What a lone hole rolls (world/blueprints.ts): nothing for a usual, dark one. */
export const loneRoll = (home: Home, cell: readonly [number, number, number], solarMasses: number) =>
  roll(LONE_HOLE, `l:${home.key} ${cell.join()}`, solarMasses);

/** A lone hole's little disc of gas, as fed()'s but of its own width and colour. */
function litOf(solarMasses: number, rare: NonNullable<ReturnType<typeof loneRoll>>) {
  const { discOuter, brightness, temperature, tilt, turn } = rare.values;
  return {
    blackHole: { ...fed(solarMasses), discOuter, brightness, temperature }, axis: anyWay(tilt, turn),
    arrival: { distance: 2.7 * discOuter, elevation: 0.22 },
    about: `Imagined: a lone black hole of ${Math.round(solarMasses)} Suns ${rare.about}.`,
  };
}

/** A lone hole as a place, with frames of its own. Make it only for one that is near. */
export function lonePlace(home: Home, cell: readonly [number, number, number], { at, solarMasses }: Lone): Place {
  const system = createFrame('system', AU, 1e4, move(home.place.position, scale(at, LIGHT_YEAR)));
  const near = createFrame('local', KM, 1e9, { frame: system, offset: [0, 0, 0] });
  const radius = horizonRadiusMetres(solarMasses);
  const code = shortCode(mixSeed(...cell, ...letters(home.key)));
  const rare = loneRoll(home, cell, solarMasses);
  const usual: Place = {
    name: `Black hole ${code}`, origin: 'imagined', position: { frame: near, offset: [0, 0, 0] }, radius, closest: 1.6,
    blackHole: bareHole(solarMasses), arrival: { distance: 16, elevation: 0.1 }, speaksWithin: SMALL_HOLES.lone.named * radius,
    listedWithin: 0, unseen: { within: SMALL_HOLES.lone.hint * 1.2 * LIGHT_YEAR, key: home.key, home: home.place, cell },
    about: `Imagined: a lone black hole of ${Math.round(solarMasses)} Suns. Only the starlight that it bends shows it.`,
  };
  return rare ? { ...usual, ...litOf(solarMasses, rare) } : usual;
}
