import type { Flight } from '../flight/flight';
import { displacement, type Position } from '../space/frames';
import { MEGAPARSEC } from '../space/units';
import { add, dot, length } from '../space/vec3';
import type { Found, Identity } from '../world/cells';
import { milkyWay, milkyWayFrame, universe } from '../world/handcrafted';
import { milkyWayHome } from '../world/home';
import { imaginedName } from '../world/imagined';
import { PLANET_SEEN } from '../world/orbiting';
import { RINGS, SATURN_KM } from '../world/saturnRings';
import type { Space } from '../world/space';
import type { Origin, Place } from '../world/types';
import type { Visits } from './Visits';

/** Radians: a place from the sprites that looks smaller is picked by looking as the sprite it came from, not as a named place. */
const SMALL = 0.01;
/**
 * In lookedAt, a star this near the middle, in radians, and this bright, as its distance in light-years squared over its
 * luminosity (about magnitude 4.5), wins over a named place further off the middle, or over an empty region.
 */
const CENTRAL = 0.02, PLAIN = 0.13;
/**
 * Pointing passes over sprites too faint for the eye, or nearly any spot of black sky would hold one. A star: its distance
 * in light-years squared over its luminosity at most this (about magnitude 5). A galaxy: its luminosity over its distance
 * in megaparsecs squared at least this (about blue magnitude 12), unless it
 * looks this large in radians, several pixels, and so shows a shape.
 */
const FAINTEST_STAR = 0.25, FAINTEST_GALAXY = 6, SHAPED = 0.008;
/** More than any galaxy's radius, in megaparsecs. */
const WIDEST_GALAXY = 0.3;

/** What a lone black hole is called until one is there. */
export const UNSEEN = 'Something unseen';
/** Whether that is so of a place: a lone hole with no gas to show it. A lit one goes by its name. */
export const isDark = (place: Place): boolean => !!place.unseen && (place.blackHole?.bare ?? true);

/** Something seen, which may not be a place yet. */
export interface Sight {
  readonly name: string;
  readonly origin: Origin;
  readonly position: Position;
  /** Metres of what is seen, out to the edge of any rings. 0 for a point. */
  readonly radius: number;
  /** The same object always has an equal key, whether or not it is a place yet. */
  readonly key: string;
  /** Makes it a place that can be flown to. */
  place(): Place;
}

const keyOf = (kind: 'star' | 'galaxy', id: Identity) => (id.from === 'catalogue'
  ? `${kind} ${id.key}`
  : `${kind} ${id.of ?? ''} ${id.level} ${id.x} ${id.y} ${id.z} ${id.index}`);

/** A planet's rings are seen too. Saturn's own are drawn further out than its body says. */
export function seenRadius({ radius, body }: Place): number {
  return radius * (body?.ownRings ? RINGS.to / SATURN_KM : body?.rings?.[1] ?? 1);
}

function sightOf(place: Place, visits: Visits): Sight {
  const visit = visits.ofPlace(place), { name, origin, position } = place;
  const whose = visit && keyOf(visit.kind, visit.found.id);
  const key = !whose ? name : place === visit.place ? whose : `${whose} ${name}`;
  return { name: isDark(place) ? UNSEEN : name, origin, position, radius: seenRadius(place), key, place: () => place };
}

/** A star or galaxy among the sprites. Makes nothing until place() is asked for. */
function spriteSight(found: Found, kind: 'star' | 'galaxy', space: Space, visits: Visits, host?: ReturnType<Visits['hosting']>): Sight {
  const known = visits.list.find((one) => one.kind === kind && keyOf(kind, one.found.id) === keyOf(kind, found.id));
  if (known) return { ...sightOf(known.place, visits), place: () => visits.visit(found, kind, host) };
  const place = () => {
    // The home's galaxy may have been visited afresh since.
    const now = host && visits.hosting();
    return visits.visit(found, kind, now && now.home.key === host!.home.key ? now : host);
  };
  const key = keyOf(kind, found.id);
  if (found.id.from === 'catalogue') {
    const { name, origin, position, radius } = space.realOf(kind)!.listing(found.id.key);
    return { name, origin, position, radius: kind === 'star' ? 0 : radius, key, place };
  }
  // Where Visits.visit puts it.
  const centre = kind === 'star' ? (host?.home ?? milkyWayHome).place.position : undefined;
  const position = centre ? { frame: centre.frame ?? milkyWayFrame, offset: add(centre.offset, found.at) } : { frame: universe, offset: found.at };
  const radius = kind === 'star' ? 0 : found.values[4] * MEGAPARSEC;
  return { name: imaginedName(kind, found), origin: 'imagined', position, radius, key, place };
}

/**
 * What the camera looks at: the place closest to the middle of the view, real or imagined, or a star or galaxy among the
 * sprites. With reach, in radians, what is pointed at along forward: only what is that near it, and can be seen.
 */
export function lookedAt(
  { position, forward }: Pick<Flight, 'position' | 'forward'>, places: readonly Place[], space: Space, visits: Visits, reach?: number,
): Sight | undefined {
  const pointing = reach !== undefined;
  let best: Place | undefined, least = reach ?? 0.12; // radians from the middle of the view
  let nearest = Infinity; // metres to the best
  // The visited star nearest the middle of those too small to be picked here: it is picked further down.
  let small: Place | undefined, off = least;
  // From inside a galaxy its stars stand in front of every other one, however large that one looks.
  const own = space.home.place;
  const inside = !!own.galaxy && length(displacement(position, own.position)) < own.radius;
  // Or one of a pair, whose own place is the space around it and is not seen.
  const companionOf = (one: Place, other?: Place) => (!!one.galaxy?.host && visits.ofPlace(one)?.host?.place === other)
    || !!other?.pair?.includes(one);
  for (const place of places) {
    if (pointing && place.empty) continue;
    const way = displacement(position, place.position), distance = length(way);
    // A planet or moon too far to be seen is not looked at.
    const world = place.orbit || place.moonlet || (place.body && place.body.kind !== 'star');
    if (distance < place.radius * Math.max(1, place.closest) || (world && distance > PLANET_SEEN)) continue;
    // A galaxy's black hole is picked only from near its centre: further off, the galaxy or a star of it is meant.
    const picked = place.unseen?.within ?? place.picksWithin ?? place.speaksWithin;
    if (picked && distance > picked) continue;
    // What the camera is inside of is all around: nothing to point at.
    if (pointing && distance < place.radius) continue;
    // Anything large counts from its edge.
    const angle = Math.max(0, Math.acos(Math.min(1, Math.max(-1, dot(way, forward) / distance))) - place.radius / distance);
    // One visited from its sprite is picked as that sprite would be: a small one, or a galaxy seen from inside one.
    if ((place.radius / distance < SMALL || (inside && place.galaxy)) && visits.list.some((visit) => visit.place === place)) {
      if (!place.galaxy && angle < off) { off = angle; small = place; }
      continue;
    }
    // Where a companion and its neighbour both cover the middle, the companion is meant.
    const inner = angle === least && companionOf(place, best);
    // Pointing at several that cover the spot means the one in front.
    const front = pointing && angle === 0 && least === 0 && distance < nearest && !companionOf(best!, place);
    if (angle < least || inner || front) { least = angle; best = place; nearest = distance; }
  }
  // A planet does not win over its own star, where that is nearer the middle.
  if (best && off < least && visits.ofPlace(small)!.within.includes(best)) return sightOf(small!, visits);
  // Bright and central wins.
  const edge = Math.cos(reach ?? 0);
  const scoreOf = (kind: 'star' | 'galaxy') => (x: number, y: number, z: number, distance: number, data: Float32Array, start: number) => {
    let wide = 0; // radians it takes up to each side
    if (pointing) {
      if (kind === 'galaxy') {
        wide = data[start + 4] / distance;
        if (wide >= 1 || (wide < SHAPED && distance * distance * FAINTEST_GALAXY > data[start + 3])) return Infinity;
      } else if (distance * distance > FAINTEST_STAR * data[start + 3]) return Infinity;
    }
    const cosine = (x * forward[0] + y * forward[1] + z * forward[2]) / distance;
    // Never more than reach and wide together leave it, and cheap.
    if (cosine < (pointing ? edge - wide : 0.995)) return Infinity;
    const angle = Math.max(0, Math.acos(Math.min(1, cosine)) - wide);
    if (pointing && angle > reach) return Infinity;
    return angle + 0.004 * Math.log(1 + (distance * distance) / data[start + 3]);
  };
  const scores = { star: scoreOf('star'), galaxy: scoreOf('galaxy') };
  // To point at one spot, most of the sky need not be read: only boxes whose ball comes within reach of it.
  const coneOf = (margin: number) => (pointing ? (x: number, y: number, z: number, radius: number) => {
    const along = x * forward[0] + y * forward[1] + z * forward[2], aside = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along));
    return along > -(radius + margin) && aside * edge - along * Math.sin(reach) <= radius + margin;
  } : undefined);
  const cones = { star: coneOf(0), galaxy: coneOf(WIDEST_GALAXY) };
  const value = (kind: 'star' | 'galaxy', found?: Found) => (found ? scores[kind](...found.offset, found.distance, found.values, 0) : Infinity);
  const host = visits.hosting();
  const bestOf = (kind: 'star' | 'galaxy') => space.streamsOf(kind)
    .map(({ stream, at }) => (stream === space.stars && !host ? undefined : stream.find(at, false, scores[kind], undefined, Infinity, cones[kind])))
    .reduce((least, found) => (value(kind, found) < value(kind, least) ? found : least));
  const star = bestOf('star');
  if (best) {
    // What is looked at straight on wins: a plain star, over an empty region or a place further off the middle.
    if (!star || star.distance ** 2 / star.values[3] > PLAIN) return sightOf(best, visits);
    const angle = Math.acos(Math.min(1, dot(star.offset, forward) / star.distance));
    return angle < CENTRAL && (best.empty || angle < least) ? spriteSight(star, 'star', space, visits, host) : sightOf(best, visits);
  }
  const galaxy = bestOf('galaxy');
  if (!galaxy && !star) return undefined;
  // Inside another galaxy its stars come before every galaxy, which is most often the very one the camera is in.
  const first = inside && own !== milkyWay && !!star;
  return first || value('star', star) <= value('galaxy', galaxy)
    ? spriteSight(star!, 'star', space, visits, host) : spriteSight(galaxy!, 'galaxy', space, visits);
}
