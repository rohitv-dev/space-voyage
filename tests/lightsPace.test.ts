import { describe, expect, it } from 'vitest';
import type { FlightInput } from '../src/flight/flight';
import { Voyage } from '../src/game/Voyage';
import { displacement, move, rebase, type Position } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { dot, scale } from '../src/space/vec3';
import { type Found } from '../src/world/cells';
import { handcrafted, milkyWayFrame, sun, sunPosition } from '../src/world/handcrafted';
import { nearest, room } from '../src/world/nearest';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { step, still, cells, loadStars } from './setup';
import { OUT, voyageAt, keepNear } from './lightsSetup';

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
  const stars = loadStars();
  const space = new Space(cells, { stars });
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
