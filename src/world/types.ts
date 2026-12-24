import type { Position } from '../space/frames';
import type { Vec3 } from '../space/vec3';
import type { GalaxyShape } from './galaxyShape';
import type { TrailShape } from './runaway';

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
  /** No disc: nothing is falling into it. */
  readonly bare?: true;
}

/** Look of one star, planet or moon. */
export interface Body {
  readonly kind: 'star' | 'earth' | 'rock' | 'gas';
  /** Main colour, 0..1. For a star, the colour of its light. */
  readonly colour: Vec3;
  readonly seed: number;
  /** Rings, from inner to outer edge, in radii. */
  readonly rings?: readonly [number, number];
  /** The star that lights it. */
  readonly sun?: Position;
  /** A star's light from afar: brightness at one light-year, and how far it is seen in light-years (see Found.reach). */
  readonly glow?: { readonly luminosity: number; readonly reach: number };
}

export interface Place {
  readonly name: string;
  /** Other names it can be found by. */
  readonly aliases?: readonly string[];
  readonly origin: Origin;
  readonly position: Position;
  /** Metres. Flight near a place is measured in these. */
  readonly radius: number;
  /** The camera is gently held outside this distance, in radii. 0 for things you can fly through. */
  readonly closest: number;
  /** Where an automatic flight ends: distance in radii, and radians above the place's equator. */
  /** above: always on the side of its axis, whichever side the camera comes from. */
  readonly arrival: { readonly distance: number; readonly elevation: number; readonly above?: true };
  /** Its north pole. Straight up if missing. */
  readonly axis?: Vec3;
  /** One short sentence for the label. */
  readonly about?: string;
  // What it is. At most one of these.
  readonly blackHole?: BlackHole;
  readonly body?: Body;
  readonly galaxy?: GalaxyShape;
  /** A thin line of young stars, with its centre halfway along. */
  readonly trail?: TrailShape;
  /** An empty region. It never sets the pace of flight. */
  readonly empty?: true;
  /** What it is in a catalogue, if it comes from one. */
  readonly catalogue?: CatalogueKey;
}

/** An object of a catalogue, by the name that lasts: a star's HYG number, or a galaxy's key. */
export interface CatalogueKey { readonly kind: 'star' | 'galaxy'; readonly key: number | string }

/** An object of a catalogue that is not a place yet: enough to list it. Voyage makes a place of it when it is chosen. */
export interface CatalogueEntry extends Pick<Place, 'name' | 'aliases' | 'origin' | 'position' | 'radius' | 'closest'> {
  readonly catalogue: CatalogueKey;
  readonly body?: undefined;
  readonly galaxy?: undefined;
  readonly empty?: undefined;
}

/** Anything that can be listed and gone to. */
export type Destination = Place | CatalogueEntry;
export const isPlace = (goal: Destination): goal is Place => 'arrival' in goal;

/** The one interface shared by catalogues, handcrafted places and procedural generation. */
export interface Provider {
  places(): readonly Place[];
}

export const UP: Vec3 = [0, 1, 0];
