import { describe, expect, it } from 'vitest';
import { displacement } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { length } from '../src/space/vec3';
import { addExtras, handcrafted, nebulae, sun } from '../src/world/handcrafted';
import { readOptions } from '../src/debug/options';
import { searchPlaces } from '../src/ui/search';

describe('the suggested places', () => {
  it('are there only when asked for', () => {
    expect(readOptions('').extras).toBe(false);
    expect(readOptions('?extras').extras).toBe(true);
    expect(searchPlaces('Orion Nebula', handcrafted.places())).toHaveLength(0);
    const clouds = nebulae.length;
    addExtras();
    const [orion] = searchPlaces('Orion Nebula', handcrafted.places());
    expect(nebulae).toHaveLength(clouds + 1);
    expect(nebulae[clouds]).toBe(orion);
    expect(length(displacement(sun.position, orion.position)) / LIGHT_YEAR).toBeCloseTo(1344, 6);
    // The Trapezium within it, in place of the catalogue's two, which are far too far.
    const stars = handcrafted.places().filter(({ name }) => name.startsWith('Theta-1 Orionis'));
    expect(stars).toHaveLength(4);
    for (const star of stars) expect(length(displacement(orion.position, star.position)) / LIGHT_YEAR).toBeLessThan(0.3);
    expect(stars.flatMap(({ hip }) => hip ?? [])).toEqual([26221, 26220]);
  });
});
