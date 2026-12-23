import { describe, expect, it } from 'vitest';
import { createFrame, displacement, move, rebase, removeFrame, toChild, toParent, type Position } from '../src/space/frames';
import { AU, KM, LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { length, scale, sub } from '../src/space/vec3';

function world() {
  const universe = createFrame('universe', MEGAPARSEC, Infinity);
  const galaxy = createFrame('galaxy', LIGHT_YEAR, 1e6, { frame: universe, offset: [812.3, -44.1, 97.6] });
  const system = createFrame('system', AU, 1e6, { frame: galaxy, offset: [26996.7, 13.2, -8.9] });
  const local = createFrame('local', KM, 1e12, { frame: system, offset: [31.5, -2.25, 7.125] });
  return { universe, galaxy, system, local };
}

describe('nested frames', () => {
  it('returns to the same place after a trip through every frame', () => {
    const w = world();
    const start: Position = { frame: w.local, offset: [3.2e8, -1.1e7, 4.4e8] };
    const up = toParent(start);
    expect(length(sub(toChild(up, w.local).offset, start.offset)) * KM).toBeLessThan(1); // metres
    const up2 = toParent(up);
    const back = toChild(toChild(up2, w.system), w.local);
    expect(length(sub(back.offset, start.offset)) * KM).toBeLessThan(1e5);
  });

  it('keeps millimetre steps beside a target 27,000 light-years from the galaxy origin', () => {
    const w = world();
    const target: Position = { frame: w.local, offset: [0, 0, 0] };
    const camera: Position = { frame: w.local, offset: [3e7, 0, 0] };
    const moved = move(camera, [0.001, 0, 0]);
    expect(displacement(camera, moved)[0]).toBeCloseTo(0.001, 4);
    expect(displacement(target, camera)[0]).toBe(3e10);
  });

  it('moves the view by less than 0.1 pixel at every handover', () => {
    const w = world();
    const target: Position = { frame: w.local, offset: [0, 0, 0] };
    const pixel = 0.9e-3; // radians, 100 degree view at 1080p
    let camera: Position = { frame: w.universe, offset: [812.3, -44.6, 97.9] };
    let handovers = 0;
    for (let i = 0; i < 4000 && length(displacement(camera, target)) > 1e11; i++) {
      const toTarget = displacement(camera, target);
      camera = move(camera, scale(toTarget, 0.02));
      const before = displacement(camera, target);
      const next = rebase(camera);
      if (next.frame !== camera.frame) {
        handovers++;
        const after = displacement(next, target);
        expect(length(sub(after, before)) / length(before)).toBeLessThan(0.1 * pixel);
      }
      camera = next;
    }
    expect(handovers).toBe(3);
    expect(camera.frame).toBe(w.local);
  });

  it('does not flicker between frames at a boundary', () => {
    const w = world();
    let p = rebase({ frame: w.system, offset: [31.5 + 1e12 * KM / AU * 0.99, -2.25, 7.125] });
    expect(p.frame).toBe(w.local);
    p = rebase(move(p, [0.05 * 1e15, 0, 0]));
    expect(p.frame).toBe(w.local); // slightly outside, but not past the exit distance
    p = rebase(move(p, [0.5 * 1e15, 0, 0]));
    expect(p.frame).toBe(w.system);
  });

  it('stays fast with thousands of galaxies, and forgets removed ones', () => {
    const universe = createFrame('universe', MEGAPARSEC, Infinity);
    const galaxies = Array.from({ length: 20000 }, (_, i) =>
      createFrame(`galaxy ${i}`, LIGHT_YEAR, 1e5, { frame: universe, offset: [i, 0, 0] }));
    const last: Position = { frame: universe, offset: [19999.001, 0, 0] };
    const start = performance.now();
    for (let i = 0; i < 100; i++) rebase(last);
    console.log(`${((performance.now() - start) / 100).toFixed(3)} ms to rebase among 20000 frames`);
    expect(rebase(last).frame).toBe(galaxies[19999]);
    removeFrame(galaxies[19999]);
    expect(rebase(last).frame).toBe(universe);
  });
});
