import type { RenderTarget } from 'three/webgpu';
import type { Detail } from './quality';
import type { Found } from '../world/cells';
import type { Home } from '../world/home';
import type { Place } from '../world/types';
import type { Space } from '../world/space';
import type { Pose } from './view';

/** Runs one named step of a frame, so that it can be timed. */
export type RunPass = (name: string, run: () => void) => void;

/** An object of the cells or a catalogue drawn exactly, by its place, as well as by its sprite. */
export interface StandIn {
  readonly found: Pick<Found, 'id'>;
  /** How far the exact one has taken over, 0..1. The sprite keeps the rest. */
  readonly share: number;
}

/** A star or galaxy from the sprites that has a place of its own. */
export interface Visited extends StandIn {
  readonly found: Found;
  readonly place: Place;
  readonly kind: 'star' | 'galaxy';
  /** A galaxy's black hole, if it is one that is drawn. */
  readonly hole?: Place;
  /** A galaxy's: what its own stars are made from. */
  readonly stars?: Home;
  /** An imagined star's: whose star it is. */
  readonly livesIn?: Home;
}

/** One moment to draw. */
export interface Moment {
  readonly pose: Pose;
  /** Everything with a name: real places, and the stars and galaxies being visited. */
  readonly places: readonly Place[];
  /** The visited ones among them. */
  readonly visited: readonly Visited[];
  /** The stars and galaxies around the camera. */
  readonly space: Space;
  /** The time in the world, in seconds. */
  readonly seconds: number;
  /** The time of the clock that planets turn and move by (world/clock.ts). */
  readonly clock: number;
  /** Seconds since the last frame, or negative after a jump. */
  readonly step: number;
  /** Adapts the exposure at once, for pictures that must repeat exactly. */
  readonly snap?: boolean;
}

/** What a layer will do this frame. rest: nothing of it can be seen. cover: it hides every layer before it. */
export type Presence = 'rest' | 'show' | 'cover';

/** One kind of thing to draw. The scene draws its layers in order, furthest first. */
export interface Layer {
  /** Follows the camera's size. most: the largest share of it that heavy effects may use. density: drawn pixels per window pixel. */
  resize(most: number, density: number): void;
  /** Builds every shader now, so nothing stalls later. target: what the layer will draw into. */
  prepare(target: RenderTarget): Promise<void>;
  /** Works out what to show. The shared camera is already up to date. */
  update(moment: Moment): Presence;
  /** Adds its light to the target, on top of the layers before it. */
  draw(target: RenderTarget, pass: RunPass): void;
  /** Changes how hard heavy effects work. Safe during flight. */
  setDetail?(detail: Detail): void;
}
