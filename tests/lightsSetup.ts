import { expect } from 'vitest';
import type { FlightInput } from '../src/flight/flight';
import { Voyage } from '../src/game/Voyage';
import { STARLIGHT, visibleBodies } from '../src/render/bodies/visible';
import { displacement, move, rebase, type Position } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { CELL_STRIDE, PER_LEVEL, STRIDE, type Found } from '../src/world/cells';
import { milkyWayFrame, sun, sunPosition } from '../src/world/handcrafted';
import { widthOf } from '../src/world/brightness';
import { starTint } from '../src/world/imagined';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { step, lens, pixelAngle, aimed, cells } from './setup';

/** What the tests of stars and their light share: a game to stand in, and a watch on one star. */

export const newSpace = () => new Space(cells);
export const OUT = normalize([0.3, 0.9, -0.2]);

/** A voyage that starts at a position, looking at another. */
export async function voyageAt(space: Space, start: Position, at: Position): Promise<Voyage> {
  const { right, up, forward, fov } = aimed(start, at);
  const voyage = new Voyage(space, { position: [0, 0, 0], right, up, forward, fov }, { ...sun, position: start, radius: 1 });
  await space.settle(voyage.flight.position);
  return voyage;
}
export const beside = (space: Space, at: Position, years: number) => voyageAt(space, rebase(move(at, scale(OUT, years * LIGHT_YEAR))), at);
export const turnTo = (voyage: Voyage, at: Position) => { voyage.flight = { ...voyage.flight, ...aimed(voyage.flight.position, at) }; };

/** A star of the stream, and where it really is. */
export interface Target { readonly found: Found; readonly size: number; readonly at: Position }

/** The stars of one level nearest to the Sun. */
export async function starsOf(space: Space, level: number, count: number): Promise<Target[]> {
  await space.settle(sunPosition);
  const stream = space.stars, perLevel = stream.capacity * STRIDE * PER_LEVEL, size = stream.sizes[level];
  const taken = new Set<number>(), found: Target[] = [];
  while (found.length < count) {
    const one = stream.find(space.starsAt, false, (_x, _y, _z, d, _data, start) => (Math.floor(start / perLevel) === level && !taken.has(start) && d > 3 ? d : Infinity))!;
    taken.add(stream.objectAt(one.id) * STRIDE);
    found.push({ found: one, size, at: { frame: milkyWayFrame, offset: one.at } });
  }
  return found;
}

export const nameOf = ({ id }: Found) => (id.from === 'cells' ? `${id.level}:${id.x}:${id.y}:${id.z}:${id.index}` : `${id.key}`);
// glow and lightsNear copy placeCellStar (render/cells/StarLayer.ts) and CellSprites.hide: change them together.
/** The light of a point as both the sprite and the body should give it. d in light-years. */
export const glow = (luminosity: number, d: number, size: number, from = 1.5) => {
  const t = Math.min(1, Math.max(0, (d / size - from) / (2 - from)));
  return Math.min(0.13 * (luminosity / (d * d)) ** 0.75, 40) * (1 - t * t * (3 - 2 * t));
};

/** One light on screen. who: the object it belongs to. way: from the camera. error: pixels from where that really is. */
export interface Light {
  readonly who: string;
  readonly kind: 'sprite' | 'point' | 'disc';
  readonly light: number;
  readonly error: number;
  readonly share: number;
  /** Where the object really is, from the centre of the galaxy, in light-years. */
  readonly place: Vec3;
}

export const pixelsBetween = (a: Vec3, b: Vec3) => Math.atan2(length(cross(a, b)), dot(a, b)) / pixelAngle;

/** Every light a frame would show within 60 pixels of a spot: all sprites of the stream, and the disc and point of every place. */
export function lightsNear(voyage: Voyage, spot: Position): Light[] {
  const { space, flight } = voyage, stream = space.stars, pose = aimed(flight.position, spot);
  const lights: Light[] = [];

  // As CellSprites.hide.
  const hidden = new Map<number, number>();
  for (const { found, kind, share } of voyage.visited) {
    const number = stream.objectAt(found.id);
    if (kind === 'star' && number >= 0 && share > 0 && hidden.size < 4) hidden.set(number, share);
  }

  const each = stream.capacity * STRIDE, least = Math.cos(60 * pixelAngle);
  const [fx, fy, fz] = pose.forward, { cells, data } = stream;
  for (let slot = 0; slot < stream.count; slot++) {
    const o = slot * CELL_STRIDE, shows = cells[o + 4];
    if (!shows) continue;
    const size = cells[o + 3];
    for (let start = slot * each; start < (slot + 1) * each && data[start + 3]; start += STRIDE) {
      const x = cells[o] + data[start] * size, y = cells[o + 1] + data[start + 1] * size, z = cells[o + 2] + data[start + 2] * size;
      if (x * fx + y * fy + z * fz < least * Math.sqrt(x * x + y * y + z * z)) continue;
      // In 32 bits, step by step, as the shader works it out.
      const way = [0, 1, 2].map((i) => Math.fround(cells[o + i] + Math.fround(data[start + i] * size))) as unknown as Vec3;
      const number = start / STRIDE, kept = 1 - (hidden.get(number) ?? 0), d = length(way);
      const light = glow(data[start + 3], d, size, cells[o + 6]) * shows * kept;
      const sharp = widthOf(light);
      if ((light * 0.5) / (sharp * sharp) < 0.0015) continue;
      const corner = [0, 1, 2].map((i) => Math.round((cells[o + i] + space.starsAt[i]) / size));
      const who = `${Math.floor(slot / PER_LEVEL)}:${corner[0]}:${corner[1]}:${corner[2]}:${number % stream.capacity}`;
      const place = [0, 1, 2].map((i) => (corner[i] + data[start + i]) * size) as unknown as Vec3;
      lights.push({ who, kind: 'sprite', light: light * Math.max(...starTint(data[start + 4])), error: pixelsBetween(way, sub(place, space.starsAt)), share: kept, place });
    }
  }

  const shares = new Map<Place, number>(voyage.visited.map((one) => [one.place, one.share]));
  for (const one of visibleBodies(voyage.places, pose, lens, shares)) {
    // Planets of other stars lie too close to their star to be told apart here: this watches stars.
    if (one.place.orbit?.rate) continue;
    const exact = displacement(flight.position, one.place.position);
    if (pixelsBetween(exact, pose.forward) > 60) continue;
    const visit = voyage.visited.find((v) => v.place === one.place);
    const who = visit ? nameOf(visit.found) : one.place.name;
    const share = visit?.share ?? 1;
    const place = scale(displacement({ frame: milkyWayFrame, offset: [0, 0, 0] }, one.place.position), 1 / LIGHT_YEAR);
    if (one.pointBox) {
      // Where the point lands on screen, turned back into a direction.
      const px = (one.spot[0] / lens.size[0] - 0.5) * 2 * lens.scale[0], py = (0.5 - one.spot[1] / lens.size[1]) * 2 * lens.scale[1];
      const way = add(pose.forward, add(scale(pose.right, px), scale(pose.up, py)));
      lights.push({ who, kind: 'point', light: Math.max(...one.light), error: pixelsBetween(way, exact), share, place });
    }
    if (one.discBox) {
      // The disc is traced around the direction in toward.
      const light = one.disc * STARLIGHT * Math.max(...one.body.colour) * one.pixels ** 2;
      lights.push({ who, kind: 'disc', light, error: pixelsBetween(one.toward, exact), share, place });
    }
  }
  return lights;
}

/** Watches one star frame after frame. */
export class Watch {
  private readonly places = new Map<string, Vec3>();
  private ratio?: number;
  private readonly name: string;
  constructor(private readonly target: Target) { this.name = nameOf(target.found); }

  /** steady: also hold the total light against what the distance alone explains. */
  frame(voyage: Voyage, steady: boolean): void {
    const names = voyage.visited.map((one) => nameOf(one.found));
    expect(new Set(names).size).toBe(names.length);
    const lights = lightsNear(voyage, this.target.at), d = length(displacement(voyage.flight.position, this.target.at)) / LIGHT_YEAR;
    const own = lights.filter((one) => one.who === this.name);

    // Every object there, the target and any other, has its own fixed place and is drawn once: at most a sprite and its
    // body, at the same spot.
    for (const who of new Set(lights.map((one) => one.who))) {
      const same = lights.filter((one) => one.who === who);
      expect(new Set(same.map((one) => one.kind)).size, `${who} drawn twice`).toBe(same.length);
      for (const one of same) {
        if (one.light > 0) expect(one.error, `${one.kind} of ${who} at ${d} ly`).toBeLessThan(0.25);
        const before = this.places.get(who);
        if (before) expect(length(sub(one.place, before))).toBeLessThan(1e-9);
        else this.places.set(who, one.place);
      }
    }
    // No two names share a place, so nothing is drawn under a second one.
    const spots = [...this.places.values()].map((p) => p.map((x) => x.toFixed(6)).join());
    expect(new Set(spots).size).toBe(spots.length);
    if (d < 1.4 * this.target.size) expect(own.length, `the target at ${d} ly`).toBeGreaterThan(0);

    const visit = voyage.visited.find((one) => nameOf(one.found) === this.name), share = visit?.share ?? 0;
    for (const one of own) if (one.kind === 'sprite') expect(one.share + share).toBeCloseTo(1, 6);
    if (!steady) return;
    const tint = Math.max(...starTint(this.target.found.values[4]));
    const pixels = visit ? Math.asin(Math.min(1, visit.place.radius / (d * LIGHT_YEAR))) / pixelAngle : 0;
    const ideal = tint * Math.max(glow(this.target.found.values[3], d, this.target.size), STARLIGHT * pixels * pixels);
    const ratio = own.reduce((sum, one) => sum + one.light, 0) / ideal;
    expect(ratio).toBeGreaterThan(0.95);
    expect(ratio).toBeLessThan(1.05);
    if (this.ratio !== undefined) expect(Math.abs(ratio - this.ratio)).toBeLessThan(0.03);
    this.ratio = ratio;
  }
}

export async function run(voyage: Voyage, frames: number, input: FlightInput, each: () => void, until = () => false): Promise<void> {
  for (let i = 0; i < frames && !until(); i++) {
    voyage.step(input, step);
    await Promise.resolve(); // lets new cells arrive
    each();
  }
}
/** As if every visited star stayed within reach, so that the list can fill: the stars here are too far apart for that. */
export const keepNear = (voyage: Voyage) => { for (const one of voyage.visited) (one as unknown as { forgetBeyond: number }).forgetBeyond = Infinity; };
export const away = (voyage: Voyage, at: Position) => length(displacement(at, voyage.flight.position));
