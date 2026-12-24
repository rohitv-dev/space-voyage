import { describe, expect, it } from 'vitest';
import { displacement } from '../src/space/frames';
import { MEGAPARSEC } from '../src/space/units';
import { cross, dot, length, scale } from '../src/space/vec3';
import { celestial } from '../src/world/directions';
import { sun } from '../src/world/handcrafted';
import { quasar, quasarAxes, quasarJet } from '../src/world/quasar';

describe('3C 273', () => {
  const way = displacement(sun.position, quasar.position), sight = scale(way, 1 / length(way));

  it('is where it was measured', () => {
    expect(length(way) / MEGAPARSEC).toBeCloseTo(640, 2);
    expect(dot(sight, celestial(187.278, 2.0525))).toBeGreaterThan(0.99999999);
  });

  it('turns its disc by a true turn, its pole along the jet', () => {
    const [x, y, z] = quasarAxes;
    expect(y).toEqual(quasar.axis);
    for (const [a, b] of [[x, y], [y, z], [z, x]]) expect(dot(a, b)).toBeCloseTo(0, 12);
    for (const a of quasarAxes) expect(length(a)).toBeCloseTo(1, 12);
    // Mirrored, the disc would turn the wrong way and the picture flip.
    expect(dot(cross(x, y), z)).toBeCloseTo(1, 12);
  });

  it('shows home the side of the jet that comes towards us', () => {
    // The shader beams up the side whose gas comes nearer: along +y, that must be this one.
    const beamed = (side: number) => (Math.sqrt(1 - quasarJet.speed ** 2) / (1 + side * quasarJet.speed * dot(quasarAxes[1], sight))) ** 3;
    expect(beamed(1) / beamed(-1)).toBeGreaterThan(10);
  });
});
