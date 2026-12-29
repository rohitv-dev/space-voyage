import { describe, expect, it } from 'vitest';
import { starRadius } from '../src/physics/stars';
import { SOLAR_RADIUS } from '../src/space/units';
import { decodeSpectrum, encodeSpectrum } from '../src/world/catalogue/spectral';
import { RealStars } from '../src/world/catalogue/stars';
import { sun } from '../src/world/handcrafted';
// @ts-expect-error a script of the converter, without types
import { spectrumOf } from '../tools/catalogue/spectrum.mjs';
import { loadStars } from './setup';

const real = new RealStars(loadStars()), { catalogue } = real;
const places = Array.from({ length: catalogue.count }, (_, i) => ({ i, place: real.place(catalogue.id[i]) }));
const looked = places.filter(({ place }) => place.body!.look);
const placeNamed = (name: string) => real.place(real.byName(name)!.catalogue!.key);
const classOf = (name: string) => decodeSpectrum(catalogue.spectrum[catalogue.id.indexOf(real.byName(name)!.catalogue!.key as number)]);

describe('the spectral classes', () => {
  it.each([
    ['Bellatrix', 'B', 2, 'III'], ['Alnilam', 'B', 0, 'Ia'], ['Rigel', 'B', 8, 'Ia'], ['Spica', 'B', 1, 'V'],
    ['Regulus', 'B', 7, 'V'], ['Sirius', 'A', 2, undefined], ['Vega', 'A', 2, 'V'], ['Mintaka', 'O', 9.5, 'II'], ['Naos', 'O', 5, 'Ia'],
  ])('are in the catalogue: %s', (name, letter, subtype, luminosity) => {
    expect(classOf(name)).toEqual({ letter, subtype, luminosity });
  });

  it('are read with care', () => {
    const read = (text: string) => spectrumOf(text) && decodeSpectrum(encodeSpectrum(spectrumOf(text)));
    expect(read('B1.5III-IVn')).toEqual({ letter: 'B', subtype: 1.5, luminosity: 'IV' });
    expect(read('B2/B3III')).toEqual({ letter: 'B', subtype: 2, luminosity: 'III' });
    expect(read('B1Ib-II')).toEqual({ letter: 'B', subtype: 1, luminosity: 'II' });
    expect(read('B7IIIe+K3III')).toEqual({ letter: 'B', subtype: 7, luminosity: 'III' });
    expect(read('B9p SiEu')).toEqual({ letter: 'B', subtype: 9, luminosity: undefined });
    for (const [text, letter] of [['DA2', 'D'], ['WC8 + O9I', 'W'], ['sdB:', 'sd'], ['B2VI', 'sd']]) expect(read(text)?.letter, text).toBe(letter);
    expect(read('B1IIIe-IV')).toEqual({ letter: 'B', subtype: 1, luminosity: 'IV' });
    expect(read('B5III/B6V')).toEqual({ letter: 'B', subtype: 5, luminosity: 'V' });
    // O and B classes not in the table are not known, rather than a nearby one.
    for (const text of ['BIII', 'B2I', 'O3III', '', 'OB', 'C5II', 'm...']) expect(encodeSpectrum(spectrumOf(text)), text).toBe(0);
  });
});

describe('the stars drawn in detail', () => {
  it('are the O and B giants and supergiants, and no dwarfs or subgiants', () => {
    for (const name of ['Bellatrix', 'Alnilam', 'Rigel', 'Mintaka', 'Naos', 'Elnath']) expect(placeNamed(name).body!.look, name).toBeDefined();
    for (const name of ['Spica', 'Regulus', 'Sirius', 'Vega', 'Acrux', 'Deneb', 'Sigma Orionis', '10 Lacertae']) expect(placeNamed(name).body!.look, name).toBeUndefined();
    expect(looked.length).toBeGreaterThan(1000);
    expect(looked.length).toBeLessThan(1100);
    for (const { i } of looked) {
      expect(catalogue.uncertain[i]).toBe(0);
      const spectrum = decodeSpectrum(catalogue.spectrum[i]);
      if (spectrum?.luminosity) expect(['Ia', 'Iab', 'Ib', 'I', 'II', 'III']).toContain(spectrum.luminosity);
      else expect(catalogue.colour[i]).toBeLessThanOrEqual(-0.17);
      expect(spectrum?.letter ?? 'B').toMatch(/^[OB]$/);
    }
  });

  // Published, roughly: Bellatrix 22,000 K and 5.8 Suns across the radius, Alnilam 27,000 K and 30 to 40, Rigel 12,100 K and 75.
  it.each([
    ['Bellatrix', 20600, 6.5], ['Alnilam', 27500, 38.4], ['Rigel', 12000, 70.6], ['Mintaka', 30800, 9.5], ['Naos', 38600, 12.3],
  ])('give %s its temperature and radius', (name, temperature, suns) => {
    const { radius, body } = placeNamed(name);
    expect(Math.abs(body!.look!.temperature - temperature)).toBeLessThan(50);
    expect(Math.abs(radius / SOLAR_RADIUS - suns)).toBeLessThan(0.1);
  });

  it('have values in range', () => {
    for (const { place } of looked) {
      const { temperature, mottle, turn, colours } = place.body!.look!;
      expect(temperature).toBeGreaterThanOrEqual(10400);
      expect(temperature).toBeLessThanOrEqual(44500);
      expect(place.radius / SOLAR_RADIUS).toBeGreaterThan(1.5);
      expect(place.radius / SOLAR_RADIUS).toBeLessThan(100);
      for (const value of [mottle!, ...turn]) expect(value > 0 && Number.isFinite(value)).toBe(true);
      for (const value of colours!.pale!) expect(value > 0.5 && value <= 1).toBe(true);
    }
  });

  it('leave the size of every other star, and the look of the Sun, as they were', () => {
    for (const { i, place } of places) {
      if (!place.body!.look) expect(place.radius).toBe(starRadius(catalogue.magnitude[i], catalogue.colour[i]) * SOLAR_RADIUS);
    }
    const added = ['grain', 'mottle', 'streamers', 'wind', 'darkening', 'deepens', 'kept', 'spill'];
    expect(Object.keys(sun.body!.look!).filter((key) => added.includes(key))).toEqual([]);
    expect(sun.body!.look).toMatchObject({ temperature: 5772, spots: 0.75, prominences: 5, activity: 1, turn: [25, 34] });
  });
});
