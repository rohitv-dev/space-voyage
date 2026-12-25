/**
 * The nucleus round a galaxy's giant black hole: a golden haze of stars too many to tell apart, and in Andromeda a thin
 * disc, blue inside, with a lopsided ring of old red stars round it (Bender and others 2005, astro-ph/0509839). Shared by
 * the stars placed there (starCells.ts) and the light drawn (render/galaxy/nucleus.wgsl.ts).
 */
import { displacement, type Position } from '../space/frames';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { smooth } from '../space/smooth';
import type { Place } from './types';

/** All to adjust by. Lengths in light-years, colours and light linear. */
export const NUCLEUS = {
  /** It fades out over these distances of the camera from the hole, so that no galaxy changes as seen from outside. */
  fade: [150, 400],
  haze: {
    /** The density is (1 + (r / core)^2)^-1.5. */
    core: 4,
    /** The light of a ray that leaves the hole; through the middle from outside it is twice this. */
    light: 0.065, colour: [1, 0.54, 0.16],
    /** How uneven it is, 0..1. */
    mottle: 0.35,
    /** Eyes adapt near the hole: this share of the light there, all of it over these distances. */
    near: 0.11, over: [3, 25],
  },
  disc: {
    /** The radius below which the disc gets no thinner. */
    floor: 0.12,
    /** Nothing is traced further from the hole than this. */
    reach: 10,
    /** The blue glow fades in over this distance from the eye. */
    near: 0.2,
    /** The blue disc: exp(-(r / size)^2), so half its light lies within 0.83 of size. light: seen face on. */
    inner: { size: 0.78, flare: 0.06, light: 0.007, colour: [0.24, 0.52, 1] },
    /** The red ring. off: how far its middle is from the hole. uneven: how much brighter one side is, 0..1. */
    outer: { radius: 5.2, width: 1.4, off: 1.2, uneven: 0.6, flare: 0.22, light: 0.065, colour: [1, 0.33, 0.025] },
    /**
     * Seen from outside the blue disc takes this many times more light than from the hole, over these distances. flare is
     * half-height over radius.
     */
    far: 12, over: [0.4, 4],
    /** Angle between its axis and our line of sight to Andromeda. */
    tilt: (55 * Math.PI) / 180,
    /** A flight to the hole ends this high above the disc's plane, on our side of it, so that its shape is seen. */
    seen: (27 * Math.PI) / 180,
  },
  /**
   * The soft unevenness of countless stars in the glow, fixed to a sphere of this radius about the hole. cells: its
   * sizes, the largest first, and weights: how much of each. amount: 0 for none. Even the finest spans several pixels
   * of the small views the lens reads (NEAR_FACE), and single stars are left to the stars placed there.
   */
  grain: { radius: 0.5, cells: [0.12, 0.066, 0.036], weights: [1, 0.7, 0.45], amount: 0.75 },
  /**
   * Imagined blue-white stars of the inner disc. end: how far out; heat: the least, 1 being bluest. faint: the share of
   * the limit on glare that most have; a few reach all of it. levels: how many of the smallest sizes of cell hold them.
   */
  stars: { count: 700, end: 1.5, heat: 0.9, faint: 0.06, levels: 2 },
} as const;

/** The only galaxy whose nucleus has a disc (Home.key). */
export const DISC_GALAXY = 'g:NGC0224';

/** The disc's axis, and the direction in its plane away from which the ring reaches further, in world axes. */
export interface DiscPlane { readonly normal: Vec3; readonly aside: Vec3 }

/** sun: where we look from. */
export function discPlane(galaxy: Place, sun: Position): DiscPlane {
  const sight = normalize(displacement(sun, galaxy.position)), pole = galaxy.axis ?? [0, 1, 0] as const;
  // Tipped from facing us towards the galaxy's own pole.
  const across = normalize(sub(pole, scale(sight, dot(pole, sight))));
  const normal = add(scale(sight, -Math.cos(NUCLEUS.disc.tilt)), scale(across, Math.sin(NUCLEUS.disc.tilt)));
  return { normal, aside: normalize(cross(normal, sight)) };
}

/** The way from the hole to where a flight to it ends, in world axes. */
export function discView(galaxy: Place, sun: Position): Vec3 {
  const { normal } = discPlane(galaxy, sun), back = normalize(displacement(galaxy.position, sun));
  const level = normalize(sub(back, scale(normal, dot(back, normal))));
  return add(scale(level, Math.cos(NUCLEUS.disc.seen)), scale(normal, Math.sin(NUCLEUS.disc.seen)));
}

/** How strongly the haze, the blue disc and the red ring show to a camera this far from the hole. All 0 far off. */
export function nucleusStrength(lightYears: number): { haze: number; inner: number; ring: number } {
  const { fade, haze, disc } = NUCLEUS, there = 1 - smooth(fade[0], fade[1], lightYears);
  return {
    haze: there * (haze.near + (1 - haze.near) * smooth(haze.over[0], haze.over[1], lightYears)),
    inner: there * (1 + (disc.far - 1) * smooth(disc.over[0], disc.over[1], lightYears)),
    ring: there,
  };
}
