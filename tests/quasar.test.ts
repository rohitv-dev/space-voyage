import { readOptions } from '../src/debug/options';
import { describe, expect, it } from 'vitest';
import { displacement } from '../src/space/frames';
import { MEGAPARSEC } from '../src/space/units';
import { cross, dot, length, scale } from '../src/space/vec3';
import { celestial } from '../src/world/directions';
import { sun } from '../src/world/handcrafted';
import { JET_END, KNOTS, MEASURED_KNOTS, measuredQuasarJet, quasar, quasarAxes, quasarJet } from '../src/world/quasar';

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

describe('the measured knots, a suggestion behind ?jet2', () => {
  it('leave the usual jet as it was, and change only the knots', () => {
    expect(quasarJet.knots).toBeUndefined();
    const { knots, ...rest } = measuredQuasarJet;
    expect(rest).toEqual(quasarJet);
    expect(knots).toHaveLength(KNOTS * 4);
  });

  it('stand at their measured shares of the length, in order outwards, and the rest are dark', () => {
    const knots = measuredQuasarJet.knots!;
    MEASURED_KNOTS.forEach(([name, out], i) => {
      expect(knots[i * 4], name).toBeCloseTo(out / JET_END, 6);
      if (i) expect(knots[i * 4]).toBeGreaterThan(knots[(i - 1) * 4]);
    });
    expect(knots[(MEASURED_KNOTS.length - 1) * 4]).toBeLessThan(1);
    for (let i = MEASURED_KNOTS.length; i < KNOTS; i++) expect(knots[i * 4 + 2]).toBe(0);
  });

  it('are asked for in the address, and not otherwise', () => {
    expect([readOptions('').jet2, readOptions('?jet2').jet2]).toEqual([false, true]);
  });
});

