/**
 * TRAPPIST-1: a small red star with seven rocky planets. Measured: its place in the sky, its distance, the star's size and
 * temperature, and each planet's size, mass, distance, light and year (Agol et al. 2021, PSJ 2, 1). We see the planets
 * cross the star, so their orbits lie edge-on to us. Imagined: every surface, and where each planet is on its orbit.
 */
import { move, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR } from '../space/units';
import { normalize, scale, type Vec3 } from '../space/vec3';
import { luminosityOf } from './brightness';
import { celestial, sidesOf } from './directions';
import { fasterText } from './orbiting';
import { describe, makeWorld, planetPlaces, SOLAR_RADIUS, type Planet, type StarFacts } from './planets';
import { starFrame } from './solarSystem';
import type { Place, Surface } from './types';

const DAY = 86400;
/** Its year of 36 hours takes a little over two minutes. */
const FASTER = 1000;
const STAR: StarFacts = { mass: 0.0898, radius: 0.119, luminosity: 0.000553, temperature: 2566 };

/** Radius and mass in Earths, distance in millions of km, light where Earth gets 1, year in days. */
export const TRAPPIST_PLANETS = [
  ['b', 1.116, 1.374, 1.73, 4.15, 1.51], ['c', 1.097, 1.308, 2.36, 2.21, 2.42], ['d', 0.788, 0.388, 3.33, 1.12, 4.05],
  ['e', 0.920, 0.692, 4.38, 0.65, 6.10], ['f', 1.045, 1.039, 5.76, 0.37, 9.21], ['g', 1.129, 1.321, 7.01, 0.25, 12.35],
  ['h', 0.755, 0.326, 9.26, 0.14, 18.77],
] as const;
/**
 * Each surface set by hand, where the maker's dice give neighbours that look alike. All of it imagined. words: for the
 * label, where the maker's kind no longer says it.
 */
const IMAGINED: readonly { readonly set: Partial<Surface>; readonly words?: string }[] = [
  // Four times Earth's light: hot, dark rock.
  { set: { ground: [0.17, 0.15, 0.15], heat: 0.3, ice: 0, craters: 0.7, pale: 0, roughness: 0.8 } },
  { set: { ground: [0.24, 0.23, 0.23], heat: 0, ice: 0.12, craters: 0.9, pale: 0.9, roughness: 0.5 } },
  { set: { ground: [0.56, 0.25, 0.13], dunes: 1, haze: 0.3, ice: 0.12, pale: 0, craters: 0.35 } },
  {
    set: { ground: [0.52, 0.37, 0.26], dunes: 0, haze: 0.45, ice: 0.46, sea: 0.2, craters: 0, pale: 0, cracks: 0.35, roughness: 0.6 },
    words: 'a sea under its star and ice beyond, one face always to it',
  },
  { set: { sea: 0.13, cracks: 1, haze: 0.3, craters: 0 }, words: 'ice round a melted sea, one face always to its star' },
  { set: { sea: 0.07, cracks: 0.85, haze: 0.25, craters: 0 }, words: 'ice round a small melted sea, one face always to its star' },
  { set: { sea: 0, cracks: 0.45, haze: 0, craters: 0.6 } },
];
/** Where each begins, so that c soon passes b, and both and d show as crescents in e's sky. */
const PHASES = [0, -0.5, -0.25, -0.05, 4.6, 5.5, 1.2];

export function trappist(sunAt: Position): { star: Place; places: Place[] } {
  // 23h06m29.4s, -05d02m29s, 40.7 light-years.
  const sight = celestial((23 + 6 / 60 + 29.4 / 3600) * 15, -(5 + 2 / 60 + 29 / 3600));
  const at = starFrame(move(sunAt, scale(sight, 40.7 * LIGHT_YEAR)));
  const star: Place = {
    name: 'TRAPPIST-1', origin: 'handcrafted', position: at, radius: STAR.radius * SOLAR_RADIUS, closest: 1.3,
    arrival: { distance: 6, elevation: 0.1 },
    about: `A real red dwarf with seven planets. Their surfaces are imagined.${fasterText(FASTER)}`,
    // Its absolute visual magnitude is 18.4: from Earth it cannot be seen.
    body: { kind: 'star', colour: [1, 0.46, 0.2], seed: 2306, glow: { luminosity: luminosityOf(18.4), reach: 8 } },
  };
  const planets = TRAPPIST_PLANETS.map(([letter, radius, mass, far, light, days], i): Planet => {
    // b and c have no sign of thick air (Webb, 2023).
    const facts = { radius, mass, light, au: (far * 1e6 * KM) / AU, airless: i < 2 };
    const made = makeWorld(2306 + i, facts, STAR);
    const world = { ...made, surface: { ...made.surface!, ...IMAGINED[i].set } };
    return { name: `TRAPPIST-1 ${letter}`, facts, period: days * DAY, phase: PHASES[i], world };
  });
  const pole: Vec3 = normalize(sidesOf(sight)[0]);
  const places = planetPlaces(at, planets, pole, FASTER, 'handcrafted',
    ({ name, world }) => `Real size and orbit. Surface imagined: ${IMAGINED[planets.findIndex((p) => p.name === name)].words ?? describe(world)}.`);
  return { star, places: [star, ...places] };
}
