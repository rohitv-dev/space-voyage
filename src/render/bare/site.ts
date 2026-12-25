/** The black holes with no disc, and the neutron stars, that BareHoleLayer can show, one at a time. */
import { horizonRadiusMetres } from '../../physics/orbits';
import { displacement, type Position } from '../../space/frames';
import { length, scale, type Vec3 } from '../../space/vec3';
import type { Cluster } from '../../world/cluster';
import type { GalaxyShape } from '../../world/galaxyShape';
import { handcrafted, milkyWay, neutronPlaces } from '../../world/handcrafted';
import { milkyWayHome } from '../../world/home';
import { inHorizons } from '../../world/neutronStars';
import { leftGalaxy, rbh1, runawayHome } from '../../world/runaway';
import type { Place } from '../../world/types';
import type { Visited } from '../Layer';

export interface Site {
  /** What is in the middle: the hole, or a neutron star. */
  readonly hole: Place;
  /** Metres of the horizon radius of its mass, the unit in which light is bent. A hole's own radius. */
  readonly horizon: number;
  /** A neutron star's radius in those. 0 for a hole. */
  readonly ball: number;
  /** The home whose stars are around it: its lasting key, and its place for now. */
  readonly key: string;
  readonly home: Place;
  /** The galaxy whose volume is in its sky. */
  readonly galaxy: Place & { readonly galaxy: GalaxyShape };
  /** Whether RBH-1's trail is in its sky too. */
  readonly trail: boolean;
  /** The cloud of a young pulsar, also in its sky. */
  readonly wind?: Place['wind'];
  /** The star that circles a small hole or feeds a neutron star, bent in its sky. */
  readonly companion?: Place;
  /** Whether the stars round it are shown brighter, to stand out. */
  readonly rich?: true;
  /** A lone small hole, which is at no galaxy's centre. */
  readonly lone?: true;
  /** The star cluster it is in the middle of: its stars and glow are bent too. */
  readonly cluster?: Cluster;
}

/**
 * Distances from the hole, in horizon radii. Its bent sky covers everything within the first, and fades in from the
 * second. A small hole's disc, drawn over it (BlackHoleLayer), fades with it.
 */
export const COVERS = 20000, FADES = 60000;

export const rbh1Site: Site = { hole: rbh1, horizon: rbh1.radius, ball: 0, key: runawayHome.key, home: runawayHome.place, galaxy: leftGalaxy, trail: true };

const stars: readonly Site[] = neutronPlaces.map((hole): Site => ({
  hole, horizon: horizonRadiusMetres(hole.neutronStar.solarMasses), ball: inHorizons(hole.neutronStar),
  key: milkyWayHome.key, home: milkyWay, galaxy: milkyWay, trail: false, wind: hole.wind, companion: hole.companion,
  // As round a small hole with a disc, the stars are as they are.
  rich: hole.fed ? undefined : true,
}));

/**
 * The other holes placed by hand that are dark or have a companion, such as Gaia BH1 and Cygnus X-1: every one is among
 * the Milky Way's stars, but RBH-1, which has a site of its own. Round a dark one the stars are rich. A disc, if it has
 * one, BlackHoleLayer draws over its sky. A cluster's hole has stars enough of its own, shown as they are.
 */
const small: readonly Site[] = handcrafted.places()
  .filter((hole) => hole !== rbh1 && hole.blackHole && (hole.companion || hole.blackHole.bare))
  .map((hole): Site => {
    const cluster = handcrafted.places().find((place) => place.cluster && place.heart === hole)?.cluster;
    return {
      hole, horizon: hole.radius, ball: 0, key: milkyWayHome.key, home: milkyWay, galaxy: milkyWay, trail: false,
      companion: hole.companion, rich: cluster ? undefined : hole.blackHole!.bare, cluster,
    };
  });

/** The galaxy whose volume shows a galaxy: a companion's is its larger neighbour's, which is visited whenever it is. */
function drawnBy(place: Place, visited: readonly Visited[]): Site['galaxy'] {
  const { host } = (place as Site['galaxy']).galaxy;
  const larger = host === undefined ? undefined : visited.find(({ found: { id } }) => id.from === 'catalogue' && id.key === host);
  return (larger?.place ?? place) as Site['galaxy'];
}

/**
 * RBH-1, the bare holes of the visited galaxies, the neutron stars, the small holes, and those beside visited stars and
 * the lone one among the places.
 */
export function sitesOf(visited: readonly Visited[], places: readonly Place[] = []): Site[] {
  const sites = [rbh1Site], imagined: Site[] = [];
  for (const { place, hole, stars: home, livesIn, found: { id } } of visited) {
    if (hole?.companion && livesIn) {
      const key = (id.from === 'cells' && id.of) || milkyWayHome.key;
      imagined.push({
        hole, horizon: hole.radius, ball: 0, key, home: livesIn.place, galaxy: drawnBy(livesIn.place, visited), trail: false, companion: place,
      });
    }
    if (!hole?.blackHole!.bare || !home) continue;
    sites.push({ hole, horizon: hole.radius, ball: 0, key: home.key, home: home.place, galaxy: drawnBy(place, visited), trail: false });
  }
  for (const hole of places) {
    if (!hole.unseen) continue;
    const { key, home } = hole.unseen;
    imagined.push({ hole, horizon: hole.radius, ball: 0, key, home, galaxy: drawnBy(home, visited), trail: false, lone: true });
  }
  return [...sites, ...stars, ...small, ...imagined];
}

/** The site fewest of its own horizon radii away, if any is within that many. eye: from its middle, in those radii. */
export function nearestSite(sites: readonly Site[], at: Position, within: number): { site: Site; eye: Vec3; distance: number } | undefined {
  let best: { site: Site; eye: Vec3; distance: number } | undefined;
  for (const site of sites) {
    const eye = scale(displacement(site.hole.position, at), 1 / site.horizon), distance = length(eye);
    if (distance <= within && distance < (best?.distance ?? Infinity)) best = { site, eye, distance };
  }
  return best;
}
