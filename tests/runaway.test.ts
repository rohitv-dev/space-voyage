import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { startFlight } from '../src/flight/flight';
import { planTrip, stepFlyTo } from '../src/flight/flyTo';
import { displacement } from '../src/space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { dot, length, scale } from '../src/space/vec3';
import { fillCells } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { celestial } from '../src/world/directions';
import { earth, milkyWay, sun } from '../src/world/handcrafted';
import { nearest } from '../src/world/nearest';
import {
  rbh1, ROWS, runawayHome, runawayTrail, STRETCHES, TRAIL_LENGTH, trailDensity, trailLine, trailShape,
} from '../src/world/runaway';
import type { Place } from '../src/world/types';

describe('RBH-1', () => {
  it('is where it was measured, with a trail as long', () => {
    const way = displacement(sun.position, rbh1.position);
    expect(length(way) / MEGAPARSEC).toBeCloseTo(3300, 2);
    expect(dot(scale(way, 1 / length(way)), celestial(40.439, -8.349))).toBeGreaterThan(0.99999999);
    // The hole is at one end of the trail, and it moves away from the middle.
    const half = displacement(runawayTrail.position, rbh1.position);
    expect((2 * length(half)) / LIGHT_YEAR).toBeCloseTo(TRAIL_LENGTH, 0);
    expect(dot(half, rbh1.axis!) / length(half)).toBeCloseTo(1, 6);
  });

  it('has its stars where the table that the shader reads puts the light', () => {
    const { table } = trailShape;
    expect(table.length).toBe(STRETCHES * ROWS * 4);
    for (let i = 0; i < STRETCHES; i++) {
      // The middle line passes through row 0, and each knot of row 1 is as strong as row 2 says.
      const line = trailLine(table, ((i + 0.5) * TRAIL_LENGTH) / STRETCHES);
      line.forEach((value, c) => expect(value).toBeCloseTo(table[4 * i + c], 2));
      const [x, y, z] = table.subarray(4 * (STRETCHES + i));
      expect(trailDensity(table, x, y, z)[1]).toBeGreaterThanOrEqual(table[4 * (2 * STRETCHES + i)] * 0.999);
    }
  });

  it('makes the same stars each time, bluer towards the hole', () => {
    const source = cook(runawayHome.recipe), size = source.sizes[5];
    // Stars of the cells about the middle line, so far from the hole: each as heat, and half-widths from the line.
    const stars = (along: number) => {
      // A block of cells about the middle line, so far from the hole.
      const [y, z] = trailLine(trailShape.table, along), [a, b, c] = trailShape.axes;
      const at = [0, 1, 2].map((n) => Math.floor((a[n] * (along - TRAIL_LENGTH / 2) + b[n] * y + c[n] * z) / size));
      const cells = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => [-1, 0, 1].map((k) => ({ level: 5, x: at[0] + i, y: at[1] + j, z: at[2] + k }))));
      const data = fillCells(source, cells);
      expect(fillCells(cook(runawayHome.recipe), cells)).toEqual(data);
      let heat = 0, count = 0, near = 0;
      cells.forEach((cell, n) => {
        for (let k = 0; k < source.capacity; k++) {
          const i = (n * source.capacity + k) * 8;
          if (!data[i + 3]) break;
          const p = [cell.x + data[i], cell.y + data[i + 1], cell.z + data[i + 2]].map((v) => v * size) as [number, number, number];
          const x = dot(p, a) + TRAIL_LENGTH / 2, [ly, lz, width] = trailLine(trailShape.table, x);
          if (Math.hypot(dot(p, b) - ly, dot(p, c) - lz) < 3 * width) near++;
          heat += data[i + 4];
          count++;
        }
      });
      // A trail of stars, not a few strays, and most of them where the glow is.
      expect(count).toBeGreaterThan(30);
      expect(near / count).toBeGreaterThan(0.6);
      return [heat / count, count];
    };
    const [young, crowd] = stars(5000), [old] = stars(180000);
    // A starburst near the tip, where stars placed anywhere in a cell would mostly miss the thin trail.
    expect(crowd).toBeGreaterThan(300);
    expect(young).toBeGreaterThan(old + 0.3);
  });
});

describe('the flight from Earth', () => {
  const goals: [string, Place][] = [['the hole', rbh1], ['its trail', runawayTrail]];
  for (const [name, goal] of goals) it(`reaches ${name} without a leap`, () => {
    let flight = startFlight(viewFromShot(shots.earth), earth), arrived = false, time = 0;
    const trip = planTrip(flight, goal, nearest([earth], flight.position), milkyWay);
    const left = () => length(displacement(goal.position, flight.position));
    for (let before = left(); !arrived && time < 200; time += 1 / 60, before = left()) {
      ({ flight, arrived } = stepFlyTo(flight, 1 / 60, trip));
      // Never closer to the goal by more than this share in one frame, nor further from it at all to speak of.
      expect(left() / before).toBeGreaterThan(0.88);
      expect(left() / before).toBeLessThan(1.001);
    }
    console.log(`${name}: ${time.toFixed(1)} s`);
    expect(arrived).toBe(true);
    expect(time).toBeLessThan(150);
    expect(Math.abs(Math.log(left() / goal.radius / goal.arrival.distance))).toBeLessThan(0.01); // as stepFlyTo has arriving
  });
});
