import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { flightView, startFlight, stepFlight, type Flight, type FlightInput } from '../src/flight/flight';
import { stepFlyTo } from '../src/flight/flyTo';
import { cross, dot, length, sub } from '../src/space/vec3';
import { sagittariusA, universe } from '../src/world/handcrafted';
import type { Place } from '../src/world/types';

const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const view = viewFromShot({ ...shots.tilted, yaw: 0, pitch: 0 });
const fly = (flight: Flight, input: FlightInput, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) flight = stepFlight(flight, input, 1 / 60, sagittariusA);
  return flight;
};
const distance = (flight: Flight) => length(flightView(flight, sagittariusA).position);

describe('flight', () => {
  it('stays put without input', () => {
    const after = flightView(fly(startFlight(view, sagittariusA), still, 2), sagittariusA);
    expect(length(sub(after.position, view.position))).toBeLessThan(1e-6);
  });

  it('eases down towards the hole and never passes the limit', () => {
    let flight = startFlight(view, sagittariusA);
    const ahead = { ...still, move: [0, 0, 1] as const, boost: true };
    flight = fly(flight, ahead, 1);
    const early = length(flight.velocity);
    flight = fly(flight, ahead, 6);
    expect(length(flight.velocity)).toBeLessThan(early / 10);
    for (let i = 0; i < 1200; i++) {
      flight = stepFlight(flight, ahead, 1 / 60, sagittariusA);
      expect(distance(flight)).toBeGreaterThan(sagittariusA.closest - 1e-6);
    }
  });

  it('arrives from a light-year away without overshooting', () => {
    let flight = startFlight(viewFromShot(shots.speck), sagittariusA);
    let before = distance(flight);
    for (let i = 0; i < 20 * 60 && distance(flight) > 10; i++) {
      flight = stepFlight(flight, { ...still, move: [0, 0, 1], boost: true }, 1 / 60, sagittariusA);
      expect(distance(flight)).toBeLessThanOrEqual(before);
      before = distance(flight);
    }
    expect(before).toBeLessThan(10);
  });

  it('turns right and up when asked, and keeps its axes square', () => {
    const start = startFlight(view, sagittariusA);
    expect(dot(stepFlight(start, { ...still, turn: [0.1, 0, 0] }, 1 / 60, sagittariusA).forward, start.right)).toBeGreaterThan(0);
    expect(dot(stepFlight(start, { ...still, turn: [0, 0.1, 0] }, 1 / 60, sagittariusA).forward, start.up)).toBeGreaterThan(0);
    const spun = fly(start, { ...still, turn: [0.03, 0.02, 0.01] }, 60);
    expect(length(sub(cross(spun.right, spun.up), [-spun.forward[0], -spun.forward[1], -spun.forward[2]]))).toBeLessThan(1e-9);
  });
});

describe('automatic flight to the hole', () => {
  const starts = {
    'a light-year away': startFlight(viewFromShot(shots.speck), sagittariusA),
    'facing exactly away': startFlight(viewFromShot({ ...shots.speck, yaw: 180 }), sagittariusA),
    'close, below and tilted': startFlight(viewFromShot({ ...shots['inside-disc'], elevation: -50, yaw: 120, pitch: 40 }), sagittariusA),
    'over the pole': startFlight(viewFromShot({ ...shots.tilted, elevation: 90 }), sagittariusA),
  };
  for (const [name, start] of Object.entries(starts)) it(`arrives level and facing the hole from ${name}`, () => {
    let flight = start, arrived = false, frames = 0;
    for (; frames < 40 * 60 && !arrived; frames++) {
      const before = flight;
      ({ flight, arrived } = stepFlyTo(flight, 1 / 60, { goal: sagittariusA }));
      expect(distance(flight)).toBeGreaterThan(sagittariusA.closest);
      // No jerks: neither the view nor the distance may jump.
      expect(dot(before.forward, flight.forward)).toBeGreaterThan(Math.cos(0.12));
      expect(Math.abs(Math.log(distance(flight) / distance(before)))).toBeLessThan(0.025);
    }
    expect(arrived).toBe(true);
    const end = flightView(flight, sagittariusA);
    expect(length(end.position)).toBeCloseTo(27, 0);
    expect(dot(end.forward, end.position) / length(end.position)).toBeLessThan(-0.9999);
    expect(end.up[1]).toBeGreaterThan(0.95);
  });
});

describe('flight to other kinds of place', () => {
  const place = (radius: number, offset: [number, number, number]): Place => ({
    name: 'test', origin: 'imagined', position: { frame: universe, offset }, radius, closest: 1.05, arrival: { distance: 3, elevation: 0.3 },
  });
  // A planet and a galaxy, both far from the origin.
  for (const [name, target] of Object.entries({ planet: place(6.4e6, [0, 0, 0]), galaxy: place(5e20, [40, -12, 200]) })) {
    it(`arrives at a ${name}`, () => {
      let flight = startFlight(viewFromShot({ ...shots.speck, yaw: 70 }), target), arrived = false;
      for (let i = 0; i < 40 * 60 && !arrived; i++) ({ flight, arrived } = stepFlyTo(flight, 1 / 60, { goal: target }));
      expect(arrived).toBe(true);
      expect(length(flightView(flight, target).position)).toBeCloseTo(3, 1);
    });
  }
});
