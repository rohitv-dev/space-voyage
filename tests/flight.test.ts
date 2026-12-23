import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { CLOSEST, flightView, startFlight, stepFlight, type Flight, type FlightInput } from '../src/flight/flight';
import { cross, dot, length, sub } from '../src/space/vec3';
import { sagittariusA } from '../src/world/handcrafted';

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
      expect(distance(flight)).toBeGreaterThan(CLOSEST - 1e-6);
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
