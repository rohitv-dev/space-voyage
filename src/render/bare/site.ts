/** The black holes with no disc, and the neutron stars, that BareHoleLayer can show, one at a time. */
import { horizonRadiusMetres } from '../../physics/orbits';
import { displacement, type Position } from '../../space/frames';
import { length, scale, type Vec3 } from '../../space/vec3';
import type { GalaxyShape } from '../../world/galaxyShape';
import { milkyWay, neutronPlaces } from '../../world/handcrafted';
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
}

export const rbh1Site: Site = { hole: rbh1, horizon: rbh1.radius, ball: 0, key: runawayHome.key, home: runawayHome.place, galaxy: leftGalaxy, trail: true };

const stars: readonly Site[] = neutronPlaces.map((hole): Site => ({
  hole, horizon: horizonRadiusMetres(hole.neutronStar.solarMasses), ball: inHorizons(hole.neutronStar),
  key: milkyWayHome.key, home: milkyWay, galaxy: milkyWay, trail: false,
}));

/** RBH-1, the bare holes of the visited galaxies and the neutron stars. */
export function sitesOf(visited: readonly Visited[]): Site[] {
  const sites = [rbh1Site];
  for (const { place, hole, stars: home } of visited) {
    if (!hole?.blackHole!.bare || !home) continue;
    let galaxy = place as Site['galaxy'];
    // A companion is drawn by its larger neighbour's volume, which is visited whenever it is.
    const { host } = galaxy.galaxy;
    if (host !== undefined) {
      const larger = visited.find(({ found: { id } }) => id.from === 'catalogue' && id.key === host);
      galaxy = (larger?.place ?? place) as Site['galaxy'];
    }
    sites.push({ hole, horizon: hole.radius, ball: 0, key: home.key, home: home.place, galaxy, trail: false });
  }
  return [...sites, ...stars];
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
