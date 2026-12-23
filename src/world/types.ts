import type { Position } from '../space/frames';

/** Where an object comes from. "imagined" objects are always labelled as such to the player. */
export type Origin = 'catalogue' | 'handcrafted' | 'imagined';

/** Look and physics of one black hole. Lengths are in horizon radii. */
export interface BlackHole {
  readonly solarMasses: number;
  readonly discInner: number;
  readonly discOuter: number;
  /** Half-thickness divided by radius. */
  readonly discThickness: number;
  /** Artistic scale: 0 is deep red, 1 is blue-white. */
  readonly temperature: number;
  readonly brightness: number;
  /** 4 is physically true. Lower softens the difference between the two sides. */
  readonly dopplerStrength: number;
  /** How many times faster than reality the gas moves. */
  readonly timeScale: number;
}

export interface Place {
  readonly name: string;
  readonly origin: Origin;
  readonly position: Position;
  /** Metres. Flight near a place is measured in these. */
  readonly radius: number;
  /** The camera is gently held outside this distance, in radii. */
  readonly closest: number;
  /** Where an automatic flight ends: distance in radii, and radians above the place's equator. */
  readonly arrival: { readonly distance: number; readonly elevation: number };
  readonly blackHole?: BlackHole;
}

/** The one interface shared by catalogues, handcrafted places and procedural generation. */
export interface Provider {
  places(): readonly Place[];
}
