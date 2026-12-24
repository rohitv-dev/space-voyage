/**
 * The shape of a spiral galaxy, shared by the stars placed in it and the clouds of light drawn for it.
 * Lengths are in galaxy radii, with y along the axis. The shader copy is in render/galaxy/galaxy.wgsl.ts.
 */
export interface GalaxyShape {
  readonly seed: number;
  readonly arms: number;
  /** Angle at which the arms open, in radians. */
  readonly pitch: number;
  /** Turns the whole pattern. */
  readonly turn: number;
  /** The disc thins out by e over this distance. */
  readonly disc: number;
  readonly thickness: number;
  readonly bulge: number;
  /** How bright its glow is drawn, if not as usual. */
  readonly glow?: number;
  /** Half-length of the central bar, or 0. */
  readonly bar: number;
}

/**
 * The drawn bulge ends softly, from the first to the second share of an oval this wide, in galaxy radii, and as high as
 * the slab that is traced, so that even a large one never shows the walls of that box. Small ones are long gone there.
 */
export const BULGE_END = { from: 0.55, to: 1, radius: 1 } as const;

/** 0 between the arms, 1 along their middle. */
export function armStrength(shape: GalaxyShape, x: number, z: number): number {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(z, x) - shape.turn - Math.log(Math.max(r, 0.02) / 0.1) / Math.tan(shape.pitch);
  return (0.5 + 0.5 * Math.cos(shape.arms * angle)) ** 2;
}

/** How crowded the stars are, about 1 at the very centre of the disc. */
export function starDensity(shape: GalaxyShape, x: number, y: number, z: number): number {
  const [disc, bulge] = densityParts(shape, x, y, z);
  return disc + bulge;
}

/** The disc's and the bulge's share of starDensity, and armStrength there. */
export function densityParts(shape: GalaxyShape, x: number, y: number, z: number): [disc: number, bulge: number, arm: number] {
  const r = Math.hypot(x, z);
  const rim = 1 - smooth(0.8, 1.05, r);
  const arm = armStrength(shape, x, z);
  const disc = Math.exp(-r / shape.disc - Math.abs(y) / shape.thickness) * (0.45 + 0.9 * arm) * rim;
  const bulge = 1.6 * Math.exp(-Math.hypot(r, y * 1.5) / shape.bulge);
  return [disc, bulge, arm];
}

export function smooth(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Radius on screen, in pixels, between which an imagined galaxy grows from a small picture into a volume. */
export const VOLUME_FROM = [40, 90] as const;
