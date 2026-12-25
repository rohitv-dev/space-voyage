/** What several test files set up the same way. */
// @ts-expect-error the game has no Node types; only the tests read files
import { readFileSync } from 'node:fs';
import type { FlightInput } from '../src/flight/flight';
import type { PixelLens } from '../src/render/bodies/visible';
import type { Pose } from '../src/render/view';
import { displacement, type Position } from '../src/space/frames';
import { cross, normalize } from '../src/space/vec3';
import { readGalaxies, readStars } from '../src/world/catalogue/read';
import { cachedCells } from './cachedCells';

/** One frame at 60 fps, in seconds, and what the player does in it. */
export const step = 1 / 60;
export const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
export const ahead: FlightInput = { ...still, move: [0, 0, 1] };

/** A 1080p screen with the game's 50 degrees from bottom to top. */
export const tangent = Math.tan((25 * Math.PI) / 180);
export const view: [number, number] = [(tangent * 16) / 9, tangent];
export const lens: PixelLens = { scale: view, size: [1920, 1080], density: 1 };
export const pixelAngle = (2 * tangent) / 1080;

export function aimed(position: Position, at: Position): Pose {
  const forward = normalize(displacement(position, at));
  const right = normalize(cross(forward, Math.abs(forward[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return { position, forward, right, up: cross(right, forward), fov: 50 };
}

/** Cells made in this thread, each only once in a test file: `new Space(cells)`. */
export const cells = cachedCells();

/** A file of the shipped catalogue. */
export const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const bytes = (name: string) => new Uint8Array(file(name)).buffer;
const names = (name: string) => JSON.parse(String(file(name))) as unknown;
export const loadStars = () => readStars(bytes('stars.bin'), names('star-names.json'));
export const loadGalaxies = () => readGalaxies(bytes('galaxies.bin'), names('galaxy-names.json'));
