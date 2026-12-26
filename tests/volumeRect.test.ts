import { describe, expect, it } from 'vitest';
import { galaxyBalls } from '../src/render/galaxy/balls';
import { KEPT_FRAMES, KeptRect, screenRect, wholeRect, type Rect } from '../src/render/volumeRect';
import { add, dot, normalize, scale, type Vec3 } from '../src/space/vec3';
import { milkyWay } from '../src/world/handcrafted';
import { seededRandom } from '../src/world/random';

const view = { right: [1, 0, 0] as Vec3, up: [0, 1, 0] as Vec3, forward: [0, 0, -1] as Vec3 };
const half: [number, number] = [0.9, 0.5], width = 1920, height = 1080;
const rectOf = (at: Vec3, radius: number) => screenRect([{ at, radius }], [0, 0, 0], view, half, width, height);

describe('the part of the picture a volume is worked on', () => {
  it('holds every point of its ball that is on screen', () => {
    const random = seededRandom(3), any = () => 2 * random() - 1;
    let missed = 0, held = 0;
    for (let i = 0; i < 400; i++) {
      const at: Vec3 = [8 * any(), 8 * any(), 8 * any()], radius = 0.1 + 5 * random(), rect = rectOf(at, radius);
      for (let j = 0; j < 100; j++) {
        const spot = add(at, scale(normalize([any(), any(), any()]), radius * random())), ahead = dot(spot, view.forward);
        if (ahead <= 1e-6) continue;
        const x = ((dot(spot, view.right) / ahead / half[0] + 1) / 2) * width;
        const y = ((1 - dot(spot, view.up) / ahead / half[1]) / 2) * height;
        if (x < 0 || y < 0 || x > width || y > height) continue;
        if (rect && x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3]) held++;
        else missed++;
      }
    }
    expect(missed).toBe(0);
    expect(held).toBeGreaterThan(1000);
  });

  it('is all of it from inside, small when far, and nothing behind or far to the side', () => {
    expect(rectOf([0, 0, -1], 2)).toEqual(wholeRect(width, height));
    const small = rectOf([0, 0, -100], 1)!;
    expect(small[2] - small[0]).toBeLessThan(160);
    expect(small.every((edge) => edge % 8 === 0)).toBe(true);
    expect(rectOf([0, 0, 10], 1)).toBeUndefined();
    expect(rectOf([10, 0, -1], 1)).toBeUndefined();
  });

  it('keeps a part for a while after it was left, and then lets it go', () => {
    const kept = new KeptRect(), seen: Rect = [0, 0, 8, 8];
    kept.add(seen);
    for (let i = 1; i < KEPT_FRAMES; i++) expect(kept.add(undefined)).toEqual(seen);
    let last: Rect | undefined = seen;
    for (let i = 0; i <= KEPT_FRAMES; i++) last = kept.add(undefined);
    expect(last).toBeUndefined();
  });

  it('is not all of it for a galaxy seen from outside, and nothing for one behind', () => {
    const balls = galaxyBalls(milkyWay.galaxy!, [0, 0, 5]);
    expect(balls[0].radius).toBeGreaterThan(1.05);
    const seen = screenRect(balls, [0, 0, 5], view, half, width, height)!;
    expect(seen).not.toEqual(wholeRect(width, height));
    expect(screenRect(balls, [0, 0, -5], view, half, width, height)).toBeUndefined();
  });
});
