/**
 * All that is heard of the game, read in read.ts. Nothing else in the game knows of sound.
 */
export type Scale = 'system' | 'stars' | 'galaxies' | 'void';
export type Near = 'none' | 'star' | 'blackHole' | 'neutronStar';

export interface Mood {
  readonly scale: Scale;
  /** The nearest notable thing. */
  readonly near: Near;
  /** How near it is: 0 far off, 1 close by. */
  readonly closeness: number;
  /** Real seconds for one turn of a neutron star. */
  readonly turn?: number;
  /** Warp speed, 0..1. */
  readonly speed: number;
  readonly flying: boolean;
}

export const QUIET: Mood = { scale: 'stars', near: 'none', closeness: 0, speed: 0, flying: false };

export type MusicMood = 'warm' | 'open' | 'sparse' | 'hush';

/** A star this near warms the music. */
const WARMED = 0.5;

/** Which music goes with where one is. */
export function musicMoodOf({ scale, near, closeness }: Mood): MusicMood {
  if (scale === 'void') return 'hush';
  if (scale === 'galaxies') return 'sparse';
  return scale === 'system' || (near === 'star' && closeness > WARMED) ? 'warm' : 'open';
}
