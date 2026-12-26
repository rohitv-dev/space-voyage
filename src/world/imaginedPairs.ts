/**
 * Imagined close pairs of stars (PAIRED_STARS in blueprints.ts): a few of the imagined stars of galaxies, the same ones
 * for every player, in the manner of ESO's artist's impressions of a "vampire" pair (eso1230) and of the touching pair
 * VFTS 352 (eso1540), and of Hercules X-1. The star stands, so that it stays where its sprite is, and its partner goes
 * round it. Both are drawn as bodies drawn out (dwarf) and the gas as WASP-12b's (form 'stream', which lies round the
 * partner and turns with the star). Such a star has no planets, disc or black hole. All numbers chosen.
 */
import { LIGHT_YEAR, SOLAR_RADIUS } from '../space/units';
import { add, cross, scale, type Vec3 } from '../space/vec3';
import { PAIRED_STARS, roll, type Rolled } from './blueprints';
import type { Found } from './cells';
import { sidesOf } from './directions';
import type { Home } from './home';
import { starRadius } from './imagined';
import { taken, youngRoll } from './imaginedDiscs';
import { hasCompanion, starSeed } from './imaginedHoles';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import { ORBITS, orbitTo, type Orbiting } from './orbiting';
import type { Nebulous, Place } from './types';

export const PAIRED = {
  /** In Suns' radii: a larger star makes a wider pair than these numbers were chosen for. */
  widest: 4,
  /** How far above the orbit a flight to the pair comes to rest, in radians, and how far off, in distances between the two. */
  elevation: 0.6,
  distance: 4,
  /**
   * How much the distance between two touching stars is of their radii together. No more than 1, or their two points
   * cross as an X instead of joining in a neck.
   */
  touching: 1,
  /** The light of the drawn-out stars' surfaces, as a share of a white dwarf's: less than 1, or they are flat white. */
  shine: 0.25,
  /**
   * The partner, in distances between the two: at most how far off a flight to it ends, and within what it takes the
   * camera along. The first is under the second, so that it does not slip away after arrival. And the height in radians
   * above the orbit that the flight ends at, which keeps the camera clear of the star wherever round it the partner is.
   */
  beside: { distance: 0.85, within: 0.95, elevation: 1 },
  /** The same for a large partner, which would fill the view from that near. The star keeps more room clear for it. */
  besideLarge: { distance: 1.5, within: 1.7, elevation: 1 },
} as const;

export type PairRoll = Rolled<keyof typeof PAIRED_STARS.ranges, keyof typeof PAIRED_STARS.variants>;

/** What the imagined star found rolls, if it is one of a pair. home: whose star it is. */
export function pairRoll(home: Home, found: Pick<Found, 'id' | 'at' | 'values'>): PairRoll | undefined {
  const { id, at, values } = found;
  if (id.from !== 'cells' || !home.place.galaxy) return undefined;
  const rolled = roll(PAIRED_STARS, `p:${id.of ?? ''}:${id.level},${id.x},${id.y},${id.z},${id.index}`, 1);
  if (!rolled || starRadius(values) > PAIRED.widest * SOLAR_RADIUS) return undefined;
  if (hasCompanion(starSeed(id)) || youngRoll(home, found)) return undefined;
  return taken(at, home.place.position) ? undefined : rolled;
}

/** The gas, in distances between the two: the partner at the middle, the star at x = 1. */
function gasShape({ id, values }: PairRoll, apart: number, colour: readonly [number, number, number], seed: number): NebulaShape {
  const { donor, tip, receiver } = values, disc = id === 'disc-pair';
  // Without a disc the stream reaches the partner itself, where a small hot spot glows.
  const round = disc ? values.ring : 1.3 * receiver;
  return {
    form: 'stream', size: apart / LIGHT_YEAR, bound: 1.25, seed, solid: donor,
    // As WASP_STREAM (wasp12.ts). No air is lit round the star.
    numbers: [
      [donor, 1 - donor * tip + 0.01, round, disc ? 0.08 : 0.5 * receiver],
      [disc ? 1.9 : 1.3, 0.034, 0.048, 0.9],
      [disc ? 0.5 : 0.1, disc ? 0.022 : 0.015, 0.05, 0],
      [receiver, 0, 0, 0],
    ],
    tints: [[colour[0], colour[1], colour[2]], [0.6, 0.75, 1], [0.9, 0.4, 0.16], [0, 0, 0], [0.55, 0.7, 1]],
    halo: { radius: 0.5, light: 0.004, core: 0.02, shine: 0 },
    // No point from afar: the star is its own.
    far: { colour: [0.8, 0.86, 1], luminosity: 0, reach: 1 },
  };
}

/** The star as it is in its pair, and the partner and any gas as places. star: as starPlace makes it. */
export function pairedStars(star: Place, rolled: PairRoll, seed: number): { star: Place; within: Place[] } {
  const contact = rolled.id === 'contact-pair';
  const { tip, period, tilt, turn, phase } = rolled.values, body = star.body!;
  // The partner's radius and the distance between the two, in metres.
  const large = contact ? rolled.values.partner * star.radius : 0;
  const apart = contact ? PAIRED.touching * (star.radius + large) : star.radius / rolled.values.donor;
  const radius = contact ? large : rolled.values.receiver * apart;

  const height = 2 * tilt - 1, flat = Math.sqrt(1 - height * height);
  const axis: Vec3 = [flat * Math.cos(2 * Math.PI * turn), height, flat * Math.sin(2 * Math.PI * turn)];
  const [p] = sidesOf(axis), q = cross(axis, p);
  const beside = contact ? PAIRED.besideLarge : PAIRED.beside, shine = PAIRED.shine;
  const system = star.position.frame.parent!, rate = (2 * Math.PI) / period;
  const path = (time: number): Vec3 => {
    const angle = 2 * Math.PI * phase + rate * time;
    return scale(add(scale(p, Math.cos(angle)), scale(q, Math.sin(angle))), apart / system.unit);
  };
  const orbit: Orbiting = {
    at: [0, 0, 0], path,
    // Only close by, as ZTF J1539's (closePair.ts): a camera by the star is not taken along.
    within: beside.within * apart, goalWithin: ORBITS * apart, leaveWithin: 1.8 * radius,
    clear: { of: star.position, within: (contact ? 1.2 : 0.6) * apart },
  };
  orbitTo(orbit, 0);
  const at = { frame: system, offset: orbit.at };
  const way = add(scale(p, Math.cos(PAIRED.elevation)), scale(axis, Math.sin(PAIRED.elevation)));

  const donor: Place = {
    ...star, axis, about: rolled.about, closest: 1.6,
    // Far enough to see both. In radii of the star.
    arrival: { distance: (PAIRED.distance * apart) / star.radius, elevation: PAIRED.elevation, way },
    body: { ...body, sun: at, dwarf: { shine, heated: 0.12, tip, hot: body.colour, joined: contact ? apart / star.radius : undefined } },
  };
  const partner: Place = {
    name: `${star.name} B`, origin: 'imagined', position: at, radius, closest: 1.6, axis, orbit, about: rolled.about,
    arrival: { distance: Math.min(10, (beside.distance * apart) / radius), elevation: beside.elevation },
    speaksWithin: 2 * apart, picksWithin: 6 * apart, listedWithin: 0,
    body: contact
      ? { kind: 'star', colour: body.colour, seed: body.seed + 1, sun: star.position, dwarf: { shine, heated: 0.12, tip, hot: body.colour, joined: -apart / radius } }
      : { kind: 'star', colour: [0.5, 0.68, 1], seed: body.seed + 1, dwarf: { shine: 1.6 } },
  };
  if (contact) return { star: donor, within: [partner] };
  const nebula = { ...setNebula(gasShape(rolled, apart, body.colour, seed), axis), turnsTo: star.position };
  const gas: Nebulous = {
    name: `${star.name}'s gas`, origin: 'imagined', position: at, radius: nebulaRadius(nebula), closest: 0, axis, nebula,
    arrival: { distance: PAIRED.distance, elevation: PAIRED.elevation, way }, about: rolled.about,
    // The stars are what is picked and listed, and from further off than this they set the pace.
    speaksWithin: 0.5 * apart, picksWithin: 1, listedWithin: 0,
  };
  return { star: donor, within: [partner, gas] };
}
