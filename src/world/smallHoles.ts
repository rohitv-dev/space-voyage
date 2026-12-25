/**
 * The small black holes among the Milky Way's stars that are real: Cygnus X-1, Gaia BH1 and SS 433, each with the star
 * that circles it. The hole stands still and the star goes round it: the hole's own motion about their middle is left out.
 */
import { solveKepler } from '../physics/kepler';
import { horizonRadiusMetres, INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import { createFrame, move, type Position } from '../space/frames';
import { AU, KM, PARSEC, SOLAR_RADIUS } from '../space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { bareHole, PACE } from './blackHoles';
import { luminosityOf } from './brightness';
import { FASTER } from './clock';
import { celestial, sidesOf } from './directions';
import { RADII, ORBITS, orbitTo, type Orbiting } from './orbiting';
import type { Jet } from './quasar';
import type { BlackHole, Body, GalaxyLook, Place } from './types';

const DAY = 86400;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

interface Pair {
  readonly name: string;
  readonly aliases: readonly string[];
  readonly about: string;
  /** Right ascension and declination in degrees, and parsecs from the Sun. */
  readonly sky: readonly [number, number];
  readonly parsecs: number;
  readonly blackHole: BlackHole;
  readonly companion: {
    readonly name: string; readonly aliases?: readonly string[]; readonly about: string;
    /** In Suns. */
    readonly radius: number;
    readonly body: Body;
    /** Its Hipparcos number, if the catalogue of stars has it too: that one is then left out. */
    readonly hip?: number;
  };
  /**
   * The orbit. days for one. au: half its long axis. tilt: degrees between it and the sky, over 90 when clockwise on the
   * sky. leans: the position angle in degrees, north through east, that its pole points to on the sky. round:
   * eccentricity. periastron and phase: degrees, for where it is nearest, and where the star starts.
   */
  readonly orbit: {
    readonly days: number; readonly au: number; readonly tilt: number; readonly leans: number; readonly round: number;
    readonly periastron: number; readonly phase: number;
  };
  /**
   * Where a flight ends: in horizon radii, radians above the orbit, and radians between the hole and the star behind it.
   * fromHome: instead on the side of the Sun, wherever the star is.
   */
  readonly arrival: { readonly distance: number; readonly elevation: number; readonly aside: number; readonly fromHome?: true };
  /** How many times faster than really the pair runs at the clock's full pace, if not as the planets. */
  readonly faster?: number;
  /** Jets along the pole of the orbit, the one towards +y of its axes coming out on the side of the pole. */
  readonly jet?: Omit<Jet, 'axes'>;
}

/** How a small fed hole looks from within its galaxy: as a point, faint. */
export const SMALL_DISC_LOOK: GalaxyLook = { tint: [1, 1, 1], wash: 0, glare: 0.15, glareTint: [1, 1, 1] };

const CYGNUS: Pair = {
  name: 'Cygnus X-1', aliases: ['Cyg X-1'],
  about: 'A black hole of about 21 Suns (estimates differ: 14 to 21) by a blue supergiant that it circles every 5.6 days.'
    + ' Mass, star and orbit are measured; the disc and surfaces are imagined.',
  // Miller-Jones et al. 2021, arXiv 2102.09091; period: Orosz et al. 2011, arXiv 1106.3689.
  sky: [299.5903, 35.2016], parsecs: 2220,
  // The disc was never seen: small, hot, thin and blue-white, all chosen.
  blackHole: {
    solarMasses: 21.2, discInner: INNERMOST_STABLE_ORBIT, discOuter: 12, discThickness: 0.03, temperature: 0.85,
    brightness: 0.7, dopplerStrength: 2, timeScale: (PACE.times * 21.2) / PACE.mass,
    galaxyLook: SMALL_DISC_LOOK,
  },
  companion: {
    name: 'HDE 226868', aliases: ['HD 226868', 'HIP 98298'],
    hip: 98298, // which the catalogue has far too near
    about: 'The blue supergiant of Cygnus X-1. It is really drawn out towards the hole; here a ball, its surface imagined.',
    radius: 22.3,
    // 31,100 K. Its absolute visual magnitude, -6.5 (Ninkov et al. 1987, https://en.wikipedia.org/wiki/HDE_226868), as if no dust dimmed it.
    body: { kind: 'star', colour: [0.6, 0.73, 1], face: 0.13, seed: 226868, glow: { luminosity: luminosityOf(-6.5), reach: 8192 } },
  },
  // Its pole leans away from the jet, which is seen at position angle -26. Where the star starts is chosen.
  orbit: { days: 5.599829, au: 0.244, tilt: 180 - 27.51, leans: 154, round: 0, periastron: 0, phase: 0 },
  arrival: { distance: 30, elevation: 0.2, aside: 0.72 },
};

const GAIA: Pair = {
  name: 'Gaia BH1', aliases: ['nearest black hole'],
  about: 'One of the nearest black holes known, 1,560 light-years away: about 9.6 Suns, dark, with a star like the Sun going round it'
    + ' every 186 days. Mass, star and orbit are measured; the close view is imagined.',
  // El-Badry et al. 2023, arXiv 2209.06833.
  sky: [262.17120816, -0.58109202], parsecs: 477,
  blackHole: bareHole(9.62),
  companion: {
    name: "Gaia BH1's star", about: 'A star like the Sun that circles a black hole. Its size, heat and orbit are measured, its surface imagined.',
    radius: 0.99,
    // 5,850 K and 1.06 Suns of light.
    body: { kind: 'star', colour: [1, 0.85, 0.69], face: 0.2, seed: 4373465, glow: { luminosity: luminosityOf(4.77), reach: 64 } },
  },
  // How the orbit lies on the sky (leans, periastron) and where the star starts are chosen.
  orbit: { days: 185.59, au: 1.4, tilt: 126.6, leans: 8, round: 0.451, periastron: 13, phase: 100 },
  // The star a little aside behind the hole, so that it is seen twice, bent round both sides.
  arrival: { distance: 16, elevation: 0.1, aside: 0.2 },
};

/** The corkscrew takes about 12 minutes a turn, and the star 56 seconds an orbit. */
const SS433_FASTER = 20000;

const SS433: Pair = {
  name: 'SS 433', aliases: ['V1343 Aquilae', 'V1343 Aql', 'corkscrew jets'],
  about: 'Probably a black hole (its mass is disputed: about 4 to 15 Suns) fed by a white supergiant. Its two jets, at a quarter'
    + ' of light speed, swing round every 162 days and draw corkscrews. Jets, orbit and distance are measured; the disc and'
    + ' surfaces are imagined, and the delay of light is not shown.',
  // Place and distance (Blundell and Bowler 2004, arXiv astro-ph/0410456), orbit 13.082 days.
  sky: [287.9565, 4.9827], parsecs: 5500,
  // 8 Suns is taken. A thick, hot disc, never seen: all chosen.
  blackHole: {
    solarMasses: 8, discInner: INNERMOST_STABLE_ORBIT, discOuter: 14, discThickness: 0.1, temperature: 0.5,
    brightness: 0.8, dopplerStrength: 2, timeScale: (PACE.times * 8) / PACE.mass,
    galaxyLook: SMALL_DISC_LOOK,
  },
  companion: {
    name: "SS 433's star", about: 'A white supergiant that feeds the disc of SS 433. Its size and surface are imagined.',
    // Its size is chosen, to about fill its share of the orbit; so is its light.
    radius: 30,
    body: { kind: 'star', colour: [0.82, 0.88, 1], face: 0.15, seed: 433, glow: { luminosity: luminosityOf(-4), reach: 512 } },
  },
  // The pole is the middle of the jets' cone: 79 degrees from our line of sight, at position angle 100 where it comes
  // towards us (Blundell and Bowler, figure 1). The orbit is taken to lie across it. au follows from 25 Suns in both.
  orbit: { days: 13.082, au: 0.318, tilt: 79, leans: 100, round: 0, periastron: 0, phase: 0 },
  // Far enough off for several turns of the corkscrew: 0.75 light-years.
  // The Sun then stands 11 degrees above the orbit's plane, from the tilt below.
  arrival: { distance: 3.0e11, elevation: radians(90 - 79), aside: 0, fromHome: true },
  faster: SS433_FASTER,
  // Cone of 20 degrees (Margon, arXiv astro-ph/0410456), 162.3 days (Cherepashchuk et al. 2025, arXiv 2506.01106), 0.26
  // of light speed. Which way round it swings, where it starts, how far it is drawn and how wide are chosen.
  jet: {
    length: 0.5, opening: 0.015, speed: 0.26, strength: 0.45, seed: 433,
    precession: { angle: radians(20), days: 162.3, start: 0, faster: SS433_FASTER },
  },
};

/** A pair as two places: the hole, with frames of its own, and its star, which moves by the clock. */
function place(pair: Pair, sunAt: Position): readonly [Place, Place] {
  const { orbit: { days, au, tilt, leans, round, periastron, phase }, blackHole, companion, arrival, faster = FASTER } = pair;
  const sight = celestial(...pair.sky), pole = celestial(0, 90);
  const north = normalize(sub(pole, scale(sight, dot(pole, sight)))), east = cross(north, sight);
  const lean = add(scale(north, Math.cos(radians(leans))), scale(east, Math.sin(radians(leans))));
  const normal = add(scale(sight, -Math.cos(radians(tilt))), scale(lean, Math.sin(radians(tilt))));
  // In the orbit: towards the nearest point, and a quarter turn on.
  const node = normalize(cross(normal, sight)), across = cross(normal, node);
  const p = add(scale(node, Math.cos(radians(periastron))), scale(across, Math.sin(radians(periastron)))), q = cross(normal, p);

  const system = createFrame('system', AU, 1e6, move(sunAt, scale(sight, pair.parsecs * PARSEC)));
  const near = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });
  const position: Position = { frame: near, offset: [0, 0, 0] };
  const size = (au * AU) / KM, rate = (2 * Math.PI * faster) / (days * DAY), radius = companion.radius * SOLAR_RADIUS;
  // Written anew as the star moves, so that a flight ends with the star where it should be.
  const way: [number, number, number] = arrival.fromHome ? [-sight[0], -sight[1], -sight[2]] : [0, 0, 0];
  const path = (time: number): Vec3 => {
    const mean = radians(phase) + rate * time;
    const E = solveKepler(Math.atan2(Math.sin(mean), Math.cos(mean)), round);
    const offset = add(scale(p, size * (Math.cos(E) - round)), scale(q, size * Math.sqrt(1 - round * round) * Math.sin(E)));
    const s = normalize(offset);
    const behind = add(scale(s, Math.cos(arrival.aside)), scale(cross(normal, s), Math.sin(arrival.aside)));
    if (!arrival.fromHome) [way[0], way[1], way[2]] = add(scale(behind, -Math.cos(arrival.elevation)), scale(normal, Math.sin(arrival.elevation)));
    return offset;
  };
  const orbit: Orbiting = {
    at: [0, 0, 0], path,
    // Not the usual way round: the hole is only a few radii of the star off, and must not be taken along from there.
    within: RADII * radius, goalWithin: ORBITS * size * KM, leaveWithin: RADII * radius,
    clear: { of: position, within: (au * AU) / 4 },
  };
  orbitTo(orbit, 0);
  const star: Place = {
    name: companion.name, aliases: companion.aliases, origin: 'handcrafted', position: { frame: near, offset: orbit.at },
    radius, closest: 1.3, arrival: { distance: 6, elevation: 0.1 }, orbit, faster, about: companion.about, body: companion.body,
    hip: companion.hip,
  };
  const side = sidesOf(normal)[0];
  const hole: Place = {
    jet: pair.jet && { ...pair.jet, axes: [side, normal, cross(side, normal)] },
    name: pair.name, aliases: pair.aliases, origin: 'handcrafted', position, radius: horizonRadiusMetres(blackHole.solarMasses),
    closest: 1.6, axis: normal, faster, about: pair.about, blackHole, companion: star,
    arrival: { distance: arrival.distance, elevation: arrival.elevation, way },
  };
  return [hole, star];
}

/** Metres from the hole to its star now. */
export const separation = ({ position, companion }: Place): number =>
  length(sub(companion!.position.offset, position.offset)) * position.frame.unit;

/** Every real pair. One more here is listed, drawn and shown without another word. Named below only for shots and tests. */
const PAIRS = [CYGNUS, GAIA, SS433];

/** Placed from the Sun. A function, so that no frame is made unless it is called. */
export function smallHoles(sunAt: Position) {
  const pairs = PAIRS.map((pair) => place(pair, sunAt));
  const [[cygnusX1, hde226868], [gaiaBH1, gaiaStar], [ss433, ss433Star]] = pairs;
  return { cygnusX1, hde226868, gaiaBH1, gaiaStar, ss433, ss433Star, places: pairs.flat() };
}
