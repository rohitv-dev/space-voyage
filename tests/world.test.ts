import { describe, expect, it } from 'vitest';
import { REAL_RADIUS } from '../src/game/Pace';
import { MEGAPARSEC } from '../src/space/units';
import { length } from '../src/space/vec3';
import { handcrafted, sagittariusA, universe } from '../src/world/handcrafted';
import { nearest } from '../src/world/nearest';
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

describe('the nearest place', () => {
  it('is judged by its surface, not its centre', () => {
    const huge = { ...sagittariusA, name: 'huge', position: { frame: universe, offset: [10, 0, 0] as const }, radius: 8 * MEGAPARSEC };
    expect(nearest([sagittariusA, huge], { frame: universe, offset: [1.5, 0, 0] }).name).toBe('huge');
    expect(nearest([sagittariusA, huge], { frame: universe, offset: [0.5, 0, 0] }).name).toBe('Sagittarius A*');
  });
});

describe('the places that are always there', () => {
  it('are no larger than the radius that free flight takes for every one of them, voids aside', () => {
    for (const { name, radius, empty } of handcrafted.places()) if (!empty) expect(radius, name).toBeLessThanOrEqual(REAL_RADIUS);
  });
});
