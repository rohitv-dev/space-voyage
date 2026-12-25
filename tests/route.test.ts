import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { startFlight, stepFlight, type Flight } from '../src/flight/flight';
import { planTrip, stepFlyTo, takeOver } from '../src/flight/flyTo';
import { displacement, move, rebase, type Position } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { dot, length, normalize, scale, sub } from '../src/space/vec3';
import { boötesVoid, earth, handcrafted, milkyWay, moon, sagittariusA, sun, universe } from '../src/world/handcrafted';
import { nearest, room } from '../src/world/nearest';
import { seededRandom } from '../src/world/random';
import type { Place } from '../src/world/types';
import { step } from './setup';

const places = handcrafted.places();
const above = startFlight(viewFromShot(shots.earth), earth);
const from = (place: Place, flight: Flight) => length(displacement(place.position, flight.position));

function travel(start: Flight, goal: Place, watch?: (flight: Flight, before: Flight, time: number) => void) {
  const trip = planTrip(start, goal, nearest(places, start.position), milkyWay);
  let flight = start, arrived = false, time = 0;
  while (!arrived && time < 200) {
    const before = flight;
    ({ flight, arrived } = stepFlyTo(flight, step, trip));
    time += step;
    watch?.(flight, before, time);
  }
  return { flight, arrived, time };
}

describe('the flight to the Boötes Void', () => {
  it('takes about 90 seconds, at the pace of the plan', () => {
    const marks: [string, number, number, number][] = [ // distance from Earth, and when to be there
      ['past the Moon', 1e9, 1.5, 5], ['a light-year', LIGHT_YEAR, 4, 9], ['2,000 light-years', 2e3 * LIGHT_YEAR, 19, 32],
      ['a million light-years', 1e6 * LIGHT_YEAR, 48, 62], ['500 million', 5e8 * LIGHT_YEAR, 70, 86],
    ];
    const seen = new Map<string, number>();
    const { arrived, time } = travel(above, boötesVoid, (flight, _, now) => {
      for (const [name, distance] of marks) if (!seen.has(name) && from(earth, flight) > distance) seen.set(name, now);
    });
    console.log([...seen].map(([name, at]) => `${name} ${at.toFixed(1)} s`).join(', '), `arrival ${time.toFixed(1)} s`);
    expect(arrived).toBe(true);
    expect(time).toBeGreaterThan(80);
    expect(time).toBeLessThan(100);
    for (const [name, , early, late] of marks) { expect(seen.get(name), name).toBeGreaterThan(early); expect(seen.get(name), name).toBeLessThan(late); }
  });

  it('looks back at the Milky Way for a few seconds, and never jerks', () => {
    let looking = 0, fastest = 0, jerk = 0, last = 0;
    travel(above, boötesVoid, (flight, before, time) => {
      const back = normalize(displacement(flight.position, milkyWay.position));
      if (dot(back, flight.forward) > 0.95 && from(milkyWay, flight) > milkyWay.radius) looking += step;
      fastest = Math.max(fastest, Math.acos(Math.min(1, dot(before.forward, flight.forward))) / step);
      // Once under way, speed may only change by a small share per frame.
      const speed = length(flight.velocity);
      if (time > 3) jerk = Math.max(jerk, Math.abs(Math.log(speed / last)));
      last = speed;
    });
    expect(looking).toBeGreaterThan(3);
    expect(looking).toBeLessThan(12);
    expect(fastest).toBeLessThan(2);
    expect(jerk).toBeLessThan(0.12);
  });

  it('hands over smoothly in the middle, and can be continued', () => {
    const near = () => nearest(places, flight.position);
    let flight = above, seconds = 0;
    const trip = planTrip(flight, boötesVoid, earth, milkyWay);
    for (; seconds < 35; seconds += step) flight = stepFlyTo(flight, step, trip).flight;
    const before = length(flight.velocity);
    flight = stepFlight(takeOver(flight, room(near(), flight.position)), { move: [0, 0, 1], turn: [0.001, 0, 0], boost: false }, step, near());
    expect(length(flight.velocity) / before).toBeGreaterThan(0.85);
    expect(length(flight.velocity) / before).toBeLessThan(1.15);
    const { arrived, time } = travel(flight, boötesVoid);
    expect(arrived).toBe(true);
    expect(time).toBeLessThan(80);
  });
});

describe('flights between any two places', () => {
  for (const [a, b] of [[earth, moon], [moon, earth], [earth, sun], [earth, sagittariusA], [sagittariusA, earth], [boötesVoid, moon], [milkyWay, sagittariusA], [sun, milkyWay]]) {
    it(`goes from ${a.name} to ${b.name}`, () => {
      const start = startFlight({ ...viewFromShot({ ...shots.tilted, distance: a.arrival.distance }) }, a);
      const { arrived, time, flight } = travel(start, b, (now) => {
        for (const place of [a, b]) if (place.closest) expect(from(place, now) / place.radius).toBeGreaterThan(place.closest * 0.99);
      });
      expect(arrived).toBe(true);
      expect(time).toBeLessThan(90);
      expect(from(b, flight) / b.radius / b.arrival.distance).toBeCloseTo(1, 1);
    });
  }
});

describe('a flight to a star', () => {
  // The second lies straight up the axis: there the view has furthest to swing on arriving.
  for (const [years, radius, ...way] of [[8.6, 1.2e9, 1, 0.3, -0.5], [8.6, 1.2e9, 0, 1, 0], [550, 5e9, 1, 0.3, -0.5]]) {
    it(`soon moves, and soon shows the star growing, ${years} light-years off towards ${way}`, () => {
      const position = move(earth.position, scale(normalize([way[0], way[1], way[2]]), years * LIGHT_YEAR));
      const star: Place = { name: 'Star', origin: 'imagined', position, radius, closest: 1.05, arrival: { distance: 6, elevation: 0.3 } };
      let faced = 0, gone = 0, close = 0, seen = 0, grown = 0, fastest = 0, last = 0, lost = 0;
      const { arrived } = travel(above, star, (flight, _, now) => {
        const left = from(star, flight), size = Math.log(radius / left);
        const off = Math.acos(Math.min(1, dot(flight.forward, normalize(displacement(flight.position, position)))));
        faced ||= off < 0.1 ? now : 0;
        if (faced) lost = Math.max(lost, off);
        gone ||= from(earth, flight) > 0.1 * LIGHT_YEAR ? now : 0;
        close ||= left < 0.3 * LIGHT_YEAR ? now : 0;
        seen ||= size > Math.log(1e-3) ? now : 0;
        grown ||= size > Math.log(0.9 / 6) ? now : 0;
        if (seen) fastest = Math.max(fastest, (size - last) / step);
        last = size;
      });
      console.log(`${years} ly: moving ${(gone - faced).toFixed(1)} s, shown ${(seen - close).toFixed(1)} s, grown ${(grown - seen).toFixed(1)} s at most ${fastest.toFixed(1)}/s, off by ${lost.toFixed(2)}`);
      expect(arrived).toBe(true);
      expect(lost).toBeLessThan(0.5); // the star is never thrown out of view
      expect(gone - faced).toBeLessThan(8);
      expect(seen - close).toBeLessThan(3);
      expect(fastest).toBeLessThan(5);
      expect(grown - seen).toBeGreaterThan(4);
      expect(grown - seen).toBeLessThan(9);
    });
  }

  it('is slow again within the system of a planet far off', () => {
    const planet = places.find((place) => place.name === 'TRAPPIST-1 b')!;
    let fastest = 0;
    const { arrived } = travel(above, planet, (flight, before) => {
      const was = from(planet, before);
      if (was < 4e11) fastest = Math.max(fastest, Math.log(was / from(planet, flight)) / step);
    });
    expect(arrived).toBe(true);
    expect(fastest).toBeLessThan(1.3);
  });
});

describe('precision', () => {
  const PIXEL = 0.87e-3; // radians, for a 50 degree view at 1080p
  /** Angle by which rounding moves an object, comparing the camera's position before and after a change of frame. */
  const shift = (a: Position, b: Position, target: Position) => {
    const p = displacement(a, target), q = displacement(b, target);
    return length(sub(p, q)) / length(p);
  };

  it('holds at every handover of the whole flight', () => {
    let worst = 0, handovers = 0;
    travel(above, boötesVoid, (flight, before) => {
      if (flight.position.frame === before.position.frame) return;
      handovers++;
      const again = rebase(flight.position);
      for (const place of places) worst = Math.max(worst, shift(flight.position, again, place.position));
    });
    expect(handovers).toBeGreaterThanOrEqual(3);
    expect(worst).toBeLessThan(0.1 * PIXEL);
  });

  it('holds while wandering anywhere, at every scale', () => {
    const random = seededRandom(5);
    for (let run = 0; run < 40; run++) {
      const place = places[Math.floor(random() * places.length)];
      let flight = startFlight(viewFromShot({ ...shots.tilted, distance: Math.max(1.1, place.closest * 1.1) * 10 ** (random() * 6), elevation: random() * 160 - 80 }), place);
      const turn = [random() * 0.02 - 0.01, random() * 0.02 - 0.01, 0] as const, boost = random() > 0.5;
      for (let i = 0; i < 600; i++) {
        const near = nearest(places, flight.position), before = flight;
        flight = stepFlight(flight, { move: [0, 0, 1], turn, boost }, step, near);
        // What the camera did, against how much each place seems to have moved.
        const moved = scale(flight.velocity, step);
        for (const seen of [near, place]) {
          const p = displacement(before.position, seen.position), q = displacement(flight.position, seen.position);
          const extra = length(sub(sub(p, q), moved)) / length(q);
          if (length(displacement(seen.position, flight.position)) > seen.radius * seen.closest * 1.0001) expect(extra).toBeLessThan(0.1 * PIXEL);
        }
      }
    }
  });

  it('never leaves the universe', () => expect(rebase({ frame: universe, offset: [1e4, 0, 0] }).frame).toBe(universe));
});
