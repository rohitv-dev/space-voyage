// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FlightInput } from '../src/flight/flight';
import { Voyage } from '../src/game/Voyage';
import type { Visited } from '../src/render/Layer';
import { STARLIGHT, visibleBodies, type Lens } from '../src/render/bodies/visible';
import { VolumeChoice } from '../src/render/galaxy/VolumeChoice';
import type { Pose } from '../src/render/view';
import { displacement, move, rebase, type Position } from '../src/space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { CELL_STRIDE, fillCells, PER_LEVEL, STRIDE, type Found } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { handcrafted, milkyWayFrame, sun, sunPosition, universe } from '../src/world/handcrafted';
import { nearest, room } from '../src/world/nearest';
import { readStars } from '../src/world/catalogue/read';
import { widthOf } from '../src/world/brightness';
import { starTint } from '../src/world/imagined';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';

const step = 1 / 60;
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const ahead: FlightInput = { ...still, move: [0, 0, 1] };

const tangent = Math.tan((25 * Math.PI) / 180);
const lens: Lens = { scale: [(tangent * 16) / 9, tangent], size: [1920, 1080], density: 1 };
const pixelAngle = (2 * tangent) / 1080;
const view = [(tangent * 16) / 9, tangent] as const;

const newSpace = () => new Space((recipe) => { const source = cook(recipe); return (cells) => Promise.resolve(fillCells(source, cells)); });
const OUT = normalize([0.3, 0.9, -0.2]);

function aimed(position: Position, at: Position): Pose {
  const forward = normalize(displacement(position, at));
  const right = normalize(cross(forward, Math.abs(forward[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return { position, forward, right, up: cross(right, forward), fov: 50 };
}

/** A voyage that starts at a position, looking at another. */
async function voyageAt(space: Space, start: Position, at: Position): Promise<Voyage> {
  const { right, up, forward, fov } = aimed(start, at);
  const voyage = new Voyage(space, { position: [0, 0, 0], right, up, forward, fov }, { ...sun, position: start, radius: 1 });
  await space.settle(voyage.flight.position);
  return voyage;
}
const beside = (space: Space, at: Position, years: number) => voyageAt(space, rebase(move(at, scale(OUT, years * LIGHT_YEAR))), at);
const turnTo = (voyage: Voyage, at: Position) => { voyage.flight = { ...voyage.flight, ...aimed(voyage.flight.position, at) }; };

/** A star of the stream, and where it really is. */
interface Target { readonly found: Found; readonly size: number; readonly at: Position }

/** The stars of one level nearest to the Sun. */
async function starsOf(space: Space, level: number, count: number): Promise<Target[]> {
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

const nameOf = ({ id }: Found) => (id.from === 'cells' ? `${id.level}:${id.x}:${id.y}:${id.z}:${id.index}` : `${id.key}`);
/** The light of a point as both the sprite and the body should give it. d in light-years. */
const glow = (luminosity: number, d: number, size: number) => {
  const t = Math.min(1, Math.max(0, (d / size - 1.5) / 0.5));
  return Math.min(0.13 * (luminosity / (d * d)) ** 0.75, 40) * (1 - t * t * (3 - 2 * t));
};

/** One light on screen. who: the object it belongs to. way: from the camera. error: pixels from where that really is. */
interface Light {
  readonly who: string;
  readonly kind: 'sprite' | 'point' | 'disc';
  readonly light: number;
  readonly error: number;
  readonly share: number;
  /** Where the object really is, from the centre of the galaxy, in light-years. */
  readonly place: Vec3;
}

const pixelsBetween = (a: Vec3, b: Vec3) => Math.atan2(length(cross(a, b)), dot(a, b)) / pixelAngle;

/** Every light a frame would show within 60 pixels of a spot: all sprites of the stream, and the disc and point of every place. */
function lightsNear(voyage: Voyage, spot: Position): Light[] {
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
      const light = glow(data[start + 3], d, size) * shows * kept;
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
class Watch {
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

async function run(voyage: Voyage, frames: number, input: FlightInput, each: () => void, until = () => false): Promise<void> {
  for (let i = 0; i < frames && !until(); i++) {
    voyage.step(input, step);
    await Promise.resolve(); // lets new cells arrive
    each();
  }
}
/** As if every visited star stayed within reach, so that the list can fill: the stars here are too far apart for that. */
const keepNear = (voyage: Voyage) => { for (const one of voyage.visited) (one as unknown as { forgetBeyond: number }).forgetBeyond = Infinity; };
const away = (voyage: Voyage, at: Position) => length(displacement(at, voyage.flight.position));

describe('each imagined star is drawn once', () => {
  for (const [what, level] of [['the smallest cells', 0], ['cells of 512 light-years', 6]] as const) {
    it(`flying by F to one from ${what}`, async () => {
      const space = newSpace(), [target] = await starsOf(space, level, 1), watch = new Watch(target);
      const voyage = await beside(space, target.at, Math.max(1, 0.02 * target.size));
      watch.frame(voyage, true);
      const place = voyage.lookedAt()!;
      expect(length(displacement(place.position, target.at))).toBeLessThan(1e-9 * LIGHT_YEAR);
      expect(voyage.lookedAt()).toBe(place);
      voyage.flyTo(place);
      await run(voyage, 90 * 60, still, () => watch.frame(voyage, true), () => !voyage.trip);
      expect(voyage.trip).toBeUndefined();
      expect(voyage.visited.find((one) => one.place === place)!.share).toBe(1);
      expect(away(voyage, place.position) / place.radius).toBeCloseTo(6, 0);
    }, 120000);

    it(`reaching one from ${what} by hand`, async () => {
      const space = newSpace(), [target] = await starsOf(space, level, 1), watch = new Watch(target);
      let years = 1.5 * Math.max(1, 0.02 * target.size);
      const voyage = await beside(space, target.at, years);
      const own = () => voyage.visited.find((one) => nameOf(one.found) === nameOf(target.found));
      // Drifting in, slowly enough to be noticed.
      while ((own()?.share ?? 0) < 1) {
        years *= 0.985;
        expect(years).toBeGreaterThan(0.005 * target.size);
        voyage.flight = { ...voyage.flight, position: rebase(move(target.at, scale(OUT, years * LIGHT_YEAR))) };
        await run(voyage, 1, still, () => watch.frame(voyage, true));
      }
      expect(years).toBeLessThan(0.02 * target.size);
      const { place } = own()!;
      turnTo(voyage, place.position);
      // Then the keys alone.
      await run(voyage, 120 * 60, ahead, () => watch.frame(voyage, true), () => away(voyage, place.position) < 3 * place.radius);
      expect(away(voyage, place.position)).toBeLessThan(3 * place.radius);
      expect(away(voyage, place.position)).toBeGreaterThanOrEqual(1.29 * place.radius);
    }, 120000);
  }

  it('through stopping early, going elsewhere, turning back, and coming back after it was forgotten', async () => {
    const space = newSpace(), [a, ...others] = await starsOf(space, 0, 8);
    const voyage = await beside(space, a.at, 2);
    // One with no named place behind either of the two, which looking would pick instead.
    const clear = (from: Position, to: Position) => voyage.places.every((place) => {
      const way = displacement(from, place.position);
      if (length(way) < place.radius) return true;
      return Math.acos(dot(normalize(way), normalize(displacement(from, to)))) - place.radius / length(way) > 0.2;
    });
    const b = others.find((other) => clear(a.at, other.at) && clear(other.at, a.at) && clear(voyage.flight.position, other.at))!;
    const first = new Watch(a), second = new Watch(b);
    const frames = milkyWayFrame.children.length;
    const both = () => { first.frame(voyage, false); second.frame(voyage, false); };
    const go = async (at: Position, seconds: number) => {
      turnTo(voyage, at);
      await space.full();
      const place = voyage.lookedAt()!;
      expect(length(displacement(place.position, at))).toBeLessThan(1e-9 * LIGHT_YEAR);
      voyage.flyTo(place);
      await run(voyage, seconds * 60, still, both, () => !voyage.trip);
      voyage.stop();
      return place;
    };
    const starA = await go(a.at, 0.8);
    const starB = await go(b.at, 0.6); // soon more than the light-years off at which A is forgotten
    // A is still there, whole.
    expect(voyage.visited.find((one) => one.place === starA)?.share).toBe(1);
    expect(starB).not.toBe(starA);
    expect(await go(a.at, 90)).toBe(starA);
    expect(voyage.visited.find((one) => one.place === starA)?.share).toBe(1);

    // Away by hand until both are forgotten.
    turnTo(voyage, a.at);
    await run(voyage, 90 * 60, { ...still, move: [0, 0, -1], boost: true }, both,
      () => !voyage.places.includes(starA) && !voyage.places.includes(starB));
    expect(voyage.places).not.toContain(starA);
    expect(voyage.places).not.toContain(starB);
    expect(milkyWayFrame.children.length).toBe(frames);
    // Chosen from a list that was opened before it went.
    voyage.flyTo(starA);
    const again = voyage.trip!.goal;
    expect(again).not.toBe(starA);
    expect(length(displacement(again.position, a.at))).toBeLessThan(1e-9 * LIGHT_YEAR);
    await run(voyage, 90 * 60, still, () => first.frame(voyage, false), () => !voyage.trip);
    expect(away(voyage, again.position) / again.radius).toBeCloseTo(6, 0);
  }, 120000);

  it('keeps the one left behind until it is far, then lets its frame go', async () => {
    const space = newSpace(), [a, b] = await starsOf(space, 0, 2);
    const voyage = await beside(space, a.at, 0.5);
    const frames = milkyWayFrame.children.length;
    const starA = voyage.lookedAt()!;
    voyage.flyTo(starA);
    await run(voyage, 90 * 60, still, () => undefined, () => !voyage.trip);
    turnTo(voyage, b.at);
    voyage.flyTo(voyage.lookedAt()!);
    const share = () => voyage.visited.find((one) => one.place === starA)?.share;
    let last = 1;
    await run(voyage, 90 * 60, still, () => {
      const now = share() ?? 0;
      if (away(voyage, starA.position) < 5 * LIGHT_YEAR) expect(now).toBe(1);
      expect(last - now).toBeLessThan(0.06);
      last = now;
    }, () => !voyage.trip);
    await run(voyage, 90 * 60, { ...still, move: [0, 0, -1], boost: true }, () => undefined, () => !voyage.places.includes(starA));
    expect(voyage.places).not.toContain(starA);
    await run(voyage, 90 * 60, { ...still, move: [0, 0, -1], boost: true }, () => undefined, () => !voyage.visited.length);
    expect(milkyWayFrame.children.length).toBe(frames);
  });

  it('joins the pace of free flight without a jolt', async () => {
    const space = newSpace(), [target] = await starsOf(space, 6, 1);
    const voyage = await beside(space, target.at, 0.015 * target.size);
    const room = () => (voyage as unknown as { pace: { room: number } }).pace.room;
    const open = room(), d = away(voyage, target.at);
    // A throttle so light that the speed covers the distance in a second and more.
    const gentle: FlightInput = { ...still, move: [0, 0, (0.8 * d) / (0.45 * open)] };
    expect(open).toBeGreaterThan(3 * d);
    let last = 0, worst = 1;
    for (let i = 0; i < 180; i++) {
      voyage.step(gentle, step);
      const speed = length(voyage.flight.velocity);
      if (i > 2 && voyage.visited.length && voyage.visited[0].share < 1) worst = Math.max(worst, last / speed);
      last = speed;
    }
    expect(voyage.visited.length).toBe(1);
    expect(voyage.visited[0].share).toBe(1);
    expect(worst).toBeLessThan(1.3);
    expect(room()).toBeLessThan(1.01 * d);
  });

  it('keeps no more than four at once, letting the furthest go gently', async () => {
    const space = newSpace(), targets = await starsOf(space, 0, 6);
    const voyage = await beside(space, targets[0].at, 2);
    const frames = milkyWayFrame.children.length;
    for (const target of targets) {
      turnTo(voyage, target.at);
      voyage.flyTo(voyage.lookedAt()!);
      keepNear(voyage);
      await run(voyage, 40, still, () => expect(voyage.visited.filter((one) => one.share > 0).length).toBeLessThanOrEqual(4));
      voyage.stop();
    }
    await run(voyage, 120, still, () => undefined);
    expect(voyage.visited.length).toBe(4);
    expect(milkyWayFrame.children.length).toBe(frames + voyage.visited.length);
  });

  it('still shows one asked for again while it was leaving to make room', async () => {
    const space = newSpace(), targets = await starsOf(space, 0, 5);
    const voyage = await beside(space, targets[0].at, 2);
    const places: Place[] = [];
    for (const target of targets) {
      turnTo(voyage, target.at);
      places.push(voyage.lookedAt()!);
      voyage.flyTo(places.at(-1)!);
      keepNear(voyage);
      await run(voyage, target === targets[4] ? 6 : 40, still, () => undefined);
      voyage.stop();
    }
    const leaving = (voyage.visited as readonly (Visited & { evicted: boolean })[]).find((one) => one.evicted);
    expect(leaving).toBeDefined();
    const goal = leaving!.place;
    voyage.flyTo(goal);
    await run(voyage, 90, still, () => expect(voyage.visited.filter((one) => one.share > 0).length).toBeLessThanOrEqual(4));
    expect(voyage.visited.find((one) => one.place === goal)?.share).toBe(1);
  });

  it('never hides the wrong star once a slot of the stream is filled anew', async () => {
    const space = newSpace(), [target] = await starsOf(space, 0, 1), { id } = target.found;
    const number = space.stars.objectAt(id);
    expect(number).toBeGreaterThanOrEqual(0);
    await space.settle(move(target.at, [40 * LIGHT_YEAR, 0, 0])); // the cell that takes its slot is five cells on
    expect(space.stars.objectAt(id)).toBe(-1);
    await space.settle(target.at);
    expect(space.stars.objectAt(id)).toBe(number);
  });
});

describe('imagined galaxies', () => {
  it('are visited by hand before their volume would show, which takes over from just that sprite', async () => {
    const space = newSpace(), start: Position = { frame: universe, offset: [30, 10, -20] };
    await space.settle(start);
    const one = space.galaxies.find(space.galaxiesAt, false, (_x, _y, _z, d, data, at) => (data[at + 4] < 0.01 ? Infinity : d))!;
    const v = one.values, at: Position = { frame: universe, offset: one.at };
    const voyage = await voyageAt(space, move(at, scale(OUT, 47 * v[4] * MEGAPARSEC)), at);
    await run(voyage, 60, still, () => undefined);
    const visit = voyage.visited.find((other) => nameOf(other.found) === nameOf(one))!;
    expect(visit.share).toBe(1);

    const choice = new VolumeChoice(), choose = (seconds: number) =>
      choice.choose([visit.place], voyage.visited, aimed(voyage.flight.position, visit.place.position), view, pixelAngle, seconds);
    expect(choose(-1)).toBeUndefined();
    voyage.flight = { ...voyage.flight, position: rebase(move(visit.place.position, scale(OUT, 15 * visit.place.radius))) };
    expect(choose(step)!.presence).toBe(0);
    for (let i = 0; i < 30; i++) choose(step);
    const full = choose(step)!;
    expect(full.presence).toBeGreaterThan(0.5);
    expect(full.standIn).toEqual([{ found: visit.found, share: full.presence }]);
  });

  it('never swap one volume for another at once', () => {
    const at = (x: number, name: string): Place => ({
      name, origin: 'imagined', position: { frame: universe, offset: [x, 0, 0] }, radius: 0.01 * MEGAPARSEC, closest: 0,
      arrival: { distance: 2.6, elevation: 0.6 }, galaxy: { seed: 1, arms: 2, pitch: 0.3, turn: 0, disc: 0.2, thickness: 0.01, bulge: 0.03, bar: 0 },
    });
    const places = [at(0, 'one'), at(0.3, 'two')], between: Position = { frame: universe, offset: [0.15, 0, 0] };
    const visited = places.map((place, index): Visited => ({ place, kind: 'galaxy', share: 1, found: { id: { from: 'catalogue', key: index } } as Found }));
    const choice = new VolumeChoice(), pose = (x: number) => aimed({ frame: universe, offset: [x, 0, 0.15] }, between);
    let last = choice.choose(places, visited, pose(0.1), view, pixelAngle, -1)!;
    let swaps = 0;
    for (let i = 0; i < 90; i++) {
      // The camera jumps past the middle: the other is now the larger one.
      const now = choice.choose(places, visited, pose(0.2), view, pixelAngle, step)!;
      if (now.galaxy !== last.galaxy) {
        swaps++;
        expect(last.presence).toBeLessThan(0.02);
        expect(now.presence).toBeLessThan(0.02);
      } else if (i) expect(Math.abs(now.presence - last.presence)).toBeLessThan(0.1);
      expect(now.standIn[0].found.id).toEqual({ from: 'catalogue', key: places.indexOf(now.galaxy) });
      last = now;
    }
    expect(swaps).toBe(1);
    expect(last.galaxy.name).toBe('two');
    expect(last.presence).toBeGreaterThan(0.3);
  });
});

describe('which galaxy gets the volume', () => {
  const galaxy = (name: string, offset: Vec3, radius = 0.01, origin: Place['origin'] = 'imagined'): Place => ({
    name, origin, position: { frame: universe, offset }, radius: radius * MEGAPARSEC, closest: 0,
    arrival: { distance: 2.6, elevation: 0.6 }, galaxy: { seed: 1, arms: 2, pitch: 0.3, turn: 0, disc: 0.2, thickness: 0.01, bulge: 0.03, bar: 0 },
  });
  const visitsOf = (places: readonly Place[]) => places.map((place, index): Visited => ({ place, kind: 'galaxy', share: 1, found: { id: { from: 'catalogue', key: index } } as Found }));
  const eye: Position = { frame: universe, offset: [0, 0, 0] };
  /** A camera at the origin, turned by an angle from -z towards +x. */
  const turned = (angle: number) => aimed(eye, { frame: universe, offset: [Math.sin(angle), 0, -Math.cos(angle)] });
  const chooser = (places: readonly Place[]) => {
    const choice = new VolumeChoice(), visited = visitsOf(places);
    return (angle: number, seconds = step, frames = 1) => {
      let chosen;
      for (let i = 0; i < frames; i++) chosen = choice.choose(places, visited, turned(angle), view, pixelAngle, seconds);
      return chosen;
    };
  };

  it('is never one behind the camera, however large', () => {
    const ahead = galaxy('ahead', [0, 0, -0.2]), behind = galaxy('behind', [0, 0, 0.12]);
    const look = chooser([ahead, behind]);
    expect(look(0, -1)!.galaxy).toBe(ahead);
    expect(look(0, step, 60)!.galaxy).toBe(ahead);
    expect(look(Math.PI, step, 60)!.galaxy).toBe(behind);
    expect(look(0, step, 60)!.galaxy).toBe(ahead);
  });

  it('is found already there on turning, and stays while nothing else is in view', () => {
    const one = galaxy('one', [0, 0, -0.15]), look = chooser([one]);
    expect(look(0, -1)!.presence).toBeGreaterThan(0.5);
    const full = look(0)!.presence;
    for (const angle of [0.5, 1.2, 2, 3, 1.2, 0]) expect(look(angle)!.presence).toBeCloseTo(full, 9);
    // Just outside the picture still counts: half its width is 40 degrees.
    const other = chooser([galaxy('near', [0, 0, -0.15]), galaxy('far', [-0.2, 0, 0])]);
    expect(other(-Math.PI / 2, -1)!.galaxy.name).toBe('far');
    expect(other((-48 * Math.PI) / 180, step, 60)!.galaxy.name).toBe('near');
  });

  it('does not pass back and forth between two of nearly one size', () => {
    const places = [galaxy('one', [-0.05, 0, -0.2]), galaxy('two', [0.05, 0, -0.19])];
    const choice = new VolumeChoice(), visited = visitsOf(places);
    const at = (x: number) => choice.choose(places, visited, aimed({ frame: universe, offset: [x, 0, 0] }, { frame: universe, offset: [x, 0, -1] }), view, pixelAngle, step)!;
    const first = at(0).galaxy;
    // Each in turn a little the larger.
    for (let i = 0; i < 300; i++) expect(at(0.008 * Math.sin(i / 5)).galaxy).toBe(first);
  });

  it('is the Milky Way from inside, whichever way one looks', () => {
    const inside = galaxy('the Milky Way', [0, 0, 0.005], 0.016, 'handcrafted'), far = galaxy('far', [0, 0, -0.1]);
    const look = chooser([inside, far]);
    for (const angle of [0, 1.5, Math.PI]) expect(look(angle, -1)!.galaxy).toBe(inside);
  });
});

/** What the pace tests reach into. */
interface Pacing {
  pace: { room: number };
  unlooked: number;
  visits: { visit(found: Found, kind: 'star'): Place; list: { place: Place; progress: number; paced: number; evicted: boolean }[] };
}

/** Far out in the disc, on the other side of the Sun from the centre: about as far from any named place as stars get. */
const OUTER: Position = { frame: milkyWayFrame, offset: scale(sunPosition.offset, 1.7) };

/** A space with the real stars, and two targets far from any named place: an imagined star and a real one. */
async function farStars() {
  const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
  const stars = readStars(new Uint8Array(file('stars.bin')).buffer, JSON.parse(String(file('star-names.json'))) as unknown);
  const space = new Space((recipe) => { const source = cook(recipe); return (cells) => Promise.resolve(fillCells(source, cells)); }, { stars });
  await space.settle(OUTER);
  const imagined = space.stars.find(space.starsAt, false, (_x, _y, _z, d, _data, start) => (space.stars.reachAt(start) === 8 && d > 3 ? d : Infinity))!;
  // The faint real star furthest from the Sun.
  let row = -1, furthest = 0;
  for (let i = 0; i < stars.count; i++) {
    const d = Math.hypot(stars.at[3 * i], stars.at[3 * i + 1], stars.at[3 * i + 2]);
    if (d > furthest && stars.magnitude[i] > 4.83) { furthest = d; row = i; }
  }
  const real = space.realStars!.blocks.found(stars.id[row])!;
  return { space, targets: [['imagined', imagined], ['real', real]] as const };
}

describe('the pace near a star far from any named place', () => {
  /** Metres of room left by the named places alone. */
  const openAt = (voyage: Voyage) => room(nearest(handcrafted.places(), voyage.flight.position), voyage.flight.position);
  /** A camera that leaves the star this many times less room than the open. 0: as close as it can come. */
  async function near(space: Space, found: Found, ratio: number) {
    const at: Position = { frame: milkyWayFrame, offset: found.at };
    const voyage = await voyageAt(space, rebase(move(at, scale(OUT, LIGHT_YEAR))), at), inside = voyage as unknown as Pacing;
    const open = openAt(voyage);
    // Its radius, from a place made and dropped again.
    const probe = inside.visits.visit(found, 'star'), { position, radius, closest } = probe;
    inside.visits.list.length = 0;
    const away = ratio ? closest * radius + open / ratio : closest * radius;
    voyage.flight = { ...voyage.flight, position: rebase(move(position, scale(OUT, away))) };
    await space.settle(voyage.flight.position);
    inside.unlooked = -Infinity; // only the test visits
    for (let i = 0; i < 1200; i++) voyage.step(still, step);
    const place = inside.visits.visit(found, 'star');
    keepNear(voyage); // the small ratios are further off than a visit of its own accord stays
    return { voyage, inside, place };
  }

  it('is taken over and given back without a jolt, at any frame rate', async () => {
    const { space, targets } = await farStars();
    const worst: string[] = [];
    for (const [kind, found] of targets) for (const wanted of [100, 1000, 100000, 0]) {
      const times: number[] = [];
      for (const rate of [60, 144]) {
        const { voyage, inside, place } = await near(space, found, wanted);
        const open = openAt(voyage), ratio = open / room(place, voyage.flight.position);
        let most = 0, last = inside.pace.room, settled = 0;
        const frames = (seconds: number, each = (_frame: number) => {}) => {
          for (let i = 0; i < seconds * rate; i++) {
            voyage.step(still, 1 / rate);
            most = Math.max(most, inside.pace.room / last, last / inside.pace.room);
            last = inside.pace.room;
            each(i);
          }
        };
        expect(last / open).toBeCloseTo(1, 6);
        frames(8, (i) => { if (!settled && inside.pace.room < 1.01 * (open / ratio)) settled = (i + 1) / rate; });
        expect(inside.pace.room * ratio / open).toBeCloseTo(1, 3);
        times.push(settled);
        // Given back halfway, asked for again, and given back for good.
        inside.visits.list[0].evicted = true;
        frames(0.25);
        inside.visits.list[0].evicted = false;
        frames(8);
        expect(inside.pace.room * ratio / open).toBeCloseTo(1, 3);
        inside.visits.list[0].evicted = true;
        frames(30);
        expect(inside.pace.room / open).toBeCloseTo(1, 2);
        expect(most, `${kind} at ${ratio.toExponential(1)}, ${rate} fps`).toBeLessThan(1.3);
        worst.push(`${kind} ratio ${ratio.toExponential(1)} at ${rate} fps: ${most.toFixed(3)} a frame, joined in ${settled.toFixed(2)} s`);
      }
      expect(Math.abs(times[0] - times[1])).toBeLessThan(0.1);
    }
    console.log(worst.join('\n'));
  }, 300000);

  it('survives a frame of no length beside a star that leaves more room than the open', async () => {
    const { space, targets: [[, found]] } = await farStars();
    const voyage = await voyageAt(space, move(sun.position, scale(OUT, LIGHT_YEAR)), sun.position), inside = voyage as unknown as Pacing;
    inside.unlooked = -Infinity; // only the test visits
    const place = inside.visits.visit(found, 'star');
    keepNear(voyage);
    expect(room(place, voyage.flight.position)).toBeGreaterThan(openAt(voyage));
    voyage.step(still, 0);
    expect(inside.visits.list.map((visit) => visit.paced)).toEqual([0]);
    expect(inside.pace.room).toBeGreaterThan(0);
  });

  it('counts at once after a jump', async () => {
    const { space, targets: [[, found]] } = await farStars();
    const { voyage, inside, place } = await near(space, found, 1000);
    voyage.jumpTo(place);
    expect(inside.visits.list.map((visit) => [visit.progress, visit.paced])).toEqual([[1, 1]]);
    await voyage.settle();
    expect(inside.pace.room / room(place, voyage.flight.position)).toBeCloseTo(1, 6);
  });

  it('brakes in time with the throttle held', async () => {
    const { space, targets } = await farStars();
    for (const [kind, found] of targets) for (const rate of [60, 144]) {
      const at: Position = { frame: milkyWayFrame, offset: found.at };
      // Slowly enough to be visited: it looks eight times a second, and must find the star still half a second away.
      const visitFrom = 0.02 * found.reach * LIGHT_YEAR, speed = (0.6 * visitFrom) / 0.5;
      const voyage = await voyageAt(space, rebase(move(at, scale(OUT, 2 * visitFrom))), at);
      const inside = voyage as unknown as Pacing, open = openAt(voyage), throttle = speed / (0.45 * open);
      voyage.flight = { ...voyage.flight, drive: scale(voyage.flight.forward, throttle), velocity: scale(voyage.flight.forward, speed) };
      const ahead: FlightInput = { ...still, move: [0, 0, throttle] };
      const toGo = () => dot(displacement(voyage.flight.position, at), voyage.flight.forward);
      let from = 0;
      for (let i = 0; i < 20 * rate; i++) {
        voyage.step(ahead, 1 / rate);
        await Promise.resolve();
        if (!from && inside.visits.list.length) from = toGo();
        expect(toGo(), `${kind} at ${rate} fps`).toBeGreaterThan(0);
      }
      expect(open / (0.02 * found.reach * LIGHT_YEAR)).toBeGreaterThan(500); // a hard braking: the case being tried
      expect(from).toBeGreaterThanOrEqual(0.5 * speed);
      expect(inside.visits.list[0].paced).toBe(1);
      // A sixth of the way at most, and the creep that the light throttle keeps up afterwards.
      expect((from - toGo()) / from, `${kind} at ${rate} fps`).toBeLessThan(1 / 6 + 0.05);
    }
  }, 120000);
});
