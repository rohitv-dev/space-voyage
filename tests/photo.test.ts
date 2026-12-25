import { describe, expect, it } from 'vitest';
import { fileName, stepped, turned, zoomed } from '../src/photo/framing';
import { Still } from '../src/photo/still';
import type { Pose } from '../src/render/view';
import { earth } from '../src/world/handcrafted';

const pose: Pose = { position: earth.position, right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], fov: 50 };

describe('photo mode', () => {
  it('holds the time of what moves, and goes on from there without a jump', () => {
    const still = new Still();
    expect(still.seconds(10)).toBe(10);
    still.held = true;
    expect([still.seconds(11), still.seconds(60)]).toEqual([10, 10]);
    still.held = false;
    expect(still.seconds(60.5)).toBeCloseTo(10.5);
    still.held = true;
    still.seconds(70);
    still.held = false;
    expect(still.seconds(71)).toBeCloseTo(11.5);
  });

  it('leaves the view it was given as it was, and keeps within its limits', () => {
    const kept = structuredClone({ ...pose, position: undefined });
    expect(turned(pose, 100, 0).forward[0]).toBeGreaterThan(0);
    expect(turned(pose, 0, 100).forward[1]).toBeGreaterThan(0);
    expect([zoomed(pose, 100, 50).fov, zoomed(pose, 0.001, 50).fov]).toEqual([90, 15]);
    expect(zoomed(pose, 1, 50).fov).toBeCloseTo(50);
    expect(zoomed({ ...pose, fov: 10 }, 1, 10).fov).toBeCloseTo(10); // a view that began beyond a limit
    expect({ ...pose, position: undefined }).toEqual(kept);
    let stops = 0;
    for (let i = 0; i < 20; i++) stops = stepped(stops, 1);
    expect(stops).toBe(3);
    for (let i = 0; i < 9; i++) stops = stepped(stops, -1);
    expect(stops).toBe(0);
  });

  it('names the file by place and time', () => {
    const at = new Date(2026, 0, 5, 9, 7, 3);
    expect(fileName('Sagittarius A*', at)).toBe('space-voyage-Sagittarius-A-2026-01-05-090703.png');
    expect(fileName('', at)).toBe('space-voyage-2026-01-05-090703.png');
  });
});
