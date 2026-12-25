/**
 * What the system map shows, from the places of the game: which stars have planets, which of those is here, where the
 * planets and the ship are on a map seen from above the orbits. Pure: it only reads.
 */
import { displacement, type Position } from '../space/frames';
import { cross, dot, length, normalize, type Vec3 } from '../space/vec3';
import { sidesOf } from '../world/directions';
import { PLANET_SEEN } from '../world/orbiting';
import { EARTH_RADIUS, GASEOUS } from '../world/planets';
import { UP, type Place } from '../world/types';

export interface PlanetSystem {
  readonly star: Place;
  /** The nearest to the star first. */
  readonly planets: readonly Place[];
}

/** The map is offered within this many outermost orbits, and never less than where planets are first seen. */
const ORBITS_AWAY = 4;
/** Leaving needs this many times the distance that offered it, so that it cannot flicker. */
const LEAVING = 1.5;
/** How far out on the map the ship is drawn at most, where the outermost orbit is 1. */
export const EDGE = 1.12;

const away = (from: Place, to: Place): number => length(displacement(from.position, to.position));

/** Lit by exactly this spot. A star's planets and their moons are. */
const litBy = ({ body }: Place, { position }: Place): boolean => {
  const sun = body?.sun;
  return !!sun && sun.frame === position.frame && sun.offset.every((value, i) => value === position.offset[i]);
};

/**
 * A moon: named after its planet, as an imagined one, or standing off the middle of the frame that another of them has
 * to itself, as ours and Io.
 */
function isMoon(one: Place, all: readonly Place[]): boolean {
  const { frame, offset } = one.position;
  return all.some((planet) => planet !== one && (
    one.name === `${planet.name} I` || one.name === `${planet.name} II`
    || (planet.position.frame === frame && planet.position.offset.every((value) => !value) && offset.some((value) => value))
  ));
}

export function systemsOf(places: readonly Place[]): PlanetSystem[] {
  const lit = places.filter(({ body }) => body?.sun && body.kind !== 'star');
  return places.filter(({ body }) => body?.kind === 'star').flatMap((star) => {
    const its = lit.filter((one) => litBy(one, star));
    const planets = its.filter((one) => !isMoon(one, its)).sort((a, b) => away(star, a) - away(star, b));
    return planets.length ? [{ star, planets }] : [];
  });
}

/** The system to offer a map of, if the ship is near one. current: the star's name of the one offered until now. */
export function systemHere(systems: readonly PlanetSystem[], ship: Position, current?: string): PlanetSystem | undefined {
  let best: PlanetSystem | undefined, nearest = Infinity;
  for (const system of systems) {
    const { star, planets } = system;
    const distance = length(displacement(star.position, ship));
    const within = Math.max(PLANET_SEEN, ORBITS_AWAY * away(star, planets[planets.length - 1]));
    if (distance < within * (star.name === current ? LEAVING : 1) && distance < nearest) [best, nearest] = [system, distance];
  }
  return best;
}

/** The pole the planets go round: the star's, or else that of the first orbit. */
export function poleOf({ star, planets }: PlanetSystem): Vec3 {
  if (star.axis) return star.axis;
  const orbit = planets[0].orbit;
  if (!orbit?.rate) return UP;
  // Two places on its circle, a quarter turn apart.
  return normalize(cross(orbit.path(0), orbit.path(Math.PI / 2 / orbit.rate)));
}

/** On a map whose outermost orbit has radius 1, the star in the middle, x to the right and y down. */
export interface Point { readonly x: number; readonly y: number; readonly radius: number }
export interface SystemMap {
  /** As the system's planets. radius: of the orbit, drawn as a circle through the planet. */
  readonly planets: readonly Point[];
  readonly ship: Point & { readonly outside: boolean };
}

/** Seen from above the pole, so that they go round anticlockwise. Radii are squeezed by a logarithm. */
export function mapOf(system: PlanetSystem, ship: Position): SystemMap {
  const pole = poleOf(system), [u] = sidesOf(pole), v = cross(pole, u);
  const flat = (position: Position) => {
    const to = displacement(system.star.position, position);
    const x = dot(to, u), y = dot(to, v);
    return { x, y, far: Math.hypot(x, y) };
  };
  const planets = system.planets.map(({ position }) => flat(position));
  const radii = planets.map(({ far }) => far);
  const soft = Math.min(...radii) / 2, outer = Math.log1p(Math.max(...radii) / soft);
  const squeeze = ({ x, y, far }: ReturnType<typeof flat>, most = Infinity) => {
    const radius = Math.log1p(far / soft) / outer, drawn = Math.min(radius, most);
    return { x: far ? (x / far) * drawn : 0, y: far ? (-y / far) * drawn : 0, radius };
  };
  const own = squeeze(flat(ship), EDGE);
  return { planets: planets.map((one) => squeeze(one)), ship: { ...own, outside: own.radius > EDGE } };
}

/** What kind of planet it is, in plain words. */
export function planetType({ body, radius }: Place): string {
  const { kind, surface } = body!;
  if (kind === 'gas') {
    const earths = radius / EARTH_RADIUS;
    return earths < GASEOUS ? 'Rocky planet under thick cloud' : earths < 6 ? 'Ice giant' : 'Gas giant';
  }
  if (kind === 'earth') return 'Ocean world';
  if (kind !== 'world' || !surface) return 'Rocky planet';
  if (surface.heat >= 0.5) return 'Lava world';
  if (surface.ice >= 0.8) return 'Ice world';
  if (surface.sea > 0) return 'Rocky world with a sea';
  return surface.dunes >= 0.5 ? 'Desert world' : 'Bare rocky world';
}

/** The few letters that tell it apart on the map. */
export function shortName({ star }: PlanetSystem, { name }: Place): string {
  const family = star.name.replace(/ A$/, '');
  return name.startsWith(family) && name.length > family.length ? name.slice(family.length).trim() : name;
}
