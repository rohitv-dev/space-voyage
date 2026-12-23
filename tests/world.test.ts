import { describe, expect, it } from 'vitest';
import { length } from '../src/space/vec3';
import { imagineStars } from '../src/world/stars';

describe('imagined stars', () => {
  const stars = imagineStars(5000, 11);

  it('repeat exactly for the same seed, and differ for another', () => {
    expect(imagineStars(5000, 11).data).toEqual(stars.data);
    expect(imagineStars(5000, 12).data).not.toEqual(stars.data);
  });

  it('are labelled as imagined', () => expect(stars.origin).toBe('imagined'));

  it('crowd towards the centre, and leave room around the hole', () => {
    const distances = Array.from({ length: stars.count }, (_, i) => length([stars.data[i * 4], stars.data[i * 4 + 1], stars.data[i * 4 + 2]]));
    expect(Math.min(...distances)).toBeGreaterThan(0.02);
    expect(Math.max(...distances)).toBeLessThan(40.01);
    // Spread evenly, only an eighth would lie in the inner half.
    expect(distances.filter((d) => d < 20).length / stars.count).toBeGreaterThan(0.4);
  });
});
