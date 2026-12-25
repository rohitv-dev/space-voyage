import type { Position } from '../space/frames';
import type { Vec3 } from '../space/vec3';
import type { CatalogueKey, Destination, Place } from '../world/types';

/** All that the journal may know of the game, and all it may ask of it. main.ts hands it over. */
export interface Game {
  /** Every place there is now: those by hand, and the stars and galaxies being visited. */
  places(): readonly Place[];
  /** An object of the catalogues, if it is there. A galaxy is looked up by its title, a star by its key. */
  listed(key: CatalogueKey, title: string): Destination | undefined;
  camera(): Camera;
  /** Where the player is, in the saved form of game/spot.ts. */
  spot(): string;
  /** A copy of the next frame drawn, without any of the page over it. */
  picture(): Promise<ImageBitmap>;
  goTo(goal: Destination): void;
  /** Whether an automatic flight is under way. */
  flying(): boolean;
  /** While it jumps, or has stopped: nothing may be found or chosen. */
  busy(): boolean;
  /** While the view is held still, as in photo mode: nothing fills, and no time counts. */
  paused?(): boolean;
  /** New pages were just filled: told once, however many. */
  found?(): void;
}

export interface Camera {
  readonly position: Position;
  readonly forward: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  /** Vertical, degrees. */
  readonly fov: number;
}

/** In the order of the panel. */
export const CHAPTERS = ['Home', 'Our galaxy', 'Other galaxies', 'Black holes', 'Neutron stars', 'The edge'] as const;
export type Chapter = (typeof CHAPTERS)[number];

/** One place to be found. */
export interface Page {
  /** Kept in every journal, so it never changes and is never used again for another place. */
  readonly id: string;
  readonly title: string;
  readonly chapter: Chapter;
  /** The place: its name, if it is placed by hand, or its key in a catalogue. */
  readonly of: string | CatalogueKey;
  /** Two or three short sentences, all true. */
  readonly facts: readonly string[];
  /** Shown until it is found: it can be followed by looking, and does not name the place. */
  readonly hint: string;
  /** Only seen from outside it, since the voyage starts inside. */
  readonly outside?: true;
}

/** A page that was filled. */
export interface Entry {
  readonly page: string;
  /** The day of the first visit, in milliseconds since 1970. */
  readonly found: number;
  /** The view then, or that of the picture, as Game.spot gave it. An old one may no longer be understood: only that view is lost. */
  readonly spot: string;
  /** A small WebP or JPEG picture as a data URL, and when the player took it: 0 if the game did by itself. */
  readonly picture?: { readonly image: string; readonly taken: number };
}
