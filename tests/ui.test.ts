import { describe, expect, it } from 'vitest';
import { move } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { groupPlaces, metresTo } from '../src/ui/groups';
import { searchPlaces } from '../src/ui/search';
import { distanceText, nameInside, originMark, originText, speedText } from '../src/ui/words';
import { boötesVoid, earth, etaPlaces, rectanglePlaces, apepPlaces, pdsPlaces, waspPlaces, pillarsPlaces, donorStars, handcrafted, milkyWay, neutronPlaces, omega, omegaHole, smallHolePlaces, sagittariusA, sun, trappist1, ztfPlaces } from '../src/world/handcrafted';
import { runawayPlaces } from '../src/world/runaway';
import { cartwheel, hoag } from '../src/world/ringGalaxies';
import { oj287 } from '../src/world/oj287';
import { glimpsePlaces } from '../src/world/glimpse17775';
import { quasarPlaces } from '../src/world/quasar';
import type { Place } from '../src/world/types';

const star: Place = { ...sun, name: 'Star ABC', origin: 'imagined' };
const galaxy: Place = { ...milkyWay, name: 'Galaxy ABC', origin: 'imagined' };

describe('words', () => {
  it('tells distances', () => {
    const cases: [number, string][] = [
      [0, '0.0 km'], [5.34e3, '5.3 km'], [9.97e3, '10 km'], [8.5e5, '850 km'], [2e7, '20,000 km'], [9.99999e8, '1.0 million km'],
      [1.2e9, '1.2 million km'], [4.3e12, '4.3 billion km'], [0.099 * LIGHT_YEAR, '937 billion km'],
      [0.1 * LIGHT_YEAR, '0.1 light-years'], [0.8 * LIGHT_YEAR, '0.8 light-years'], [26670 * LIGHT_YEAR, '26,700 light-years'],
      [2.5e6 * LIGHT_YEAR, '2.5 million light-years'], [7.22e8 * LIGHT_YEAR, '722 million light-years'],
    ];
    for (const [metres, text] of cases) expect(distanceText(metres)).toBe(text);
  });

  it('tells speeds, and says nothing when almost still', () => {
    const light = 299792458;
    const cases: [number, string][] = [
      [0, ''], [100, ''], [1.2e4, '12 km/s'], [1.5e8, '150,000 km/s'], [light, 'light speed'], [3 * light, '3 times light speed'],
      [2.4e6 * light, '2.4 million times light speed'], [5e9 * light, '5.0 billion times light speed'], [6e15 * light, '6,000 trillion times light speed'],
    ];
    for (const [speed, text] of cases) expect(speedText(speed)).toBe(text);
  });

  it('says what is real', () => {
    expect([boötesVoid, earth, star].map(originText)).toEqual(['Real', 'Real place, drawn by us', 'Imagined']);
    expect([boötesVoid, earth, star].map(originMark)).toEqual(['Real', 'Real', 'Imagined']);
    expect(nameInside(boötesVoid)).toBe('the Boötes Void');
  });
});

describe('the list of destinations', () => {
  it('groups every place once', () => {
    const all = [...handcrafted.places(), star, galaxy], groups = groupPlaces(all);
    expect(groups.map((group) => group.title)).toEqual(['Near Earth and the Sun', 'In our galaxy', 'Far away']);
    expect(groups[0].places[0]).toBe(earth);
    expect(groups[0].places).toContain(sun);
    expect(groups[1].places).toEqual([sagittariusA, ...trappist1.places, ...neutronPlaces, ...donorStars, ...smallHolePlaces, omega, omegaHole, ...ztfPlaces, ...etaPlaces, ...rectanglePlaces, ...apepPlaces, ...pdsPlaces, ...waspPlaces, ...pillarsPlaces, star]);
    expect(groups[2].places).toEqual([milkyWay, boötesVoid, ...runawayPlaces, ...quasarPlaces, oj287, hoag, cartwheel, ...glimpsePlaces, galaxy]);
    expect(groups.flatMap((group) => group.places)).toHaveLength(all.length);
  });

  it('puts a star of another galaxy far away', () => {
    expect(groupPlaces([{ ...star, position: quasarPlaces[0].position }]).map((group) => group.title)).toEqual(['Far away']);
  });

  it('leaves out empty groups', () => expect(groupPlaces([boötesVoid]).map((group) => group.title)).toEqual(['Far away']));

  it('measures to the surface of solid things only', () => {
    const above = (place: Place, metres: number) => move(place.position, [metres, 0, 0]);
    expect(metresTo(earth, above(earth, earth.radius + 2e7))).toBeCloseTo(2e7, 0);
    expect(metresTo(earth, earth.position)).toBe(0);
    expect(metresTo(milkyWay, above(milkyWay, LIGHT_YEAR)) / LIGHT_YEAR).toBeCloseTo(1);
  });
});

describe('finding a destination', () => {
  const places = handcrafted.places();
  const find = (query: string) => searchPlaces(query, places).map((place) => place.name);

  it('puts the right place first, however it is typed', () => {
    const cases: [string, string][] = [
      ['Saggitarius A*', 'Sagittarius A*'], ['saggit', 'Sagittarius A*'], ['sgr a*', 'Sagittarius A*'], ['sgra', 'Sagittarius A*'],
      ['black hole', 'Sagittarius A*'], ['blackhole', 'Sagittarius A*'], ['galactic centre', 'Sagittarius A*'],
      ['galactic center', 'Sagittarius A*'], ['bootes', 'The Boötes Void'], ['home', 'Earth'], ['jupitre', 'Jupiter'],
      ['SATURN', 'Saturn'], ['the sun', 'The Sun'], ['sol', 'The Sun'], ['luna', 'The Moon'], ['milkyway', 'The Milky Way'],
      ['our galaxy', 'The Milky Way'],
    ];
    for (const [query, name] of cases) expect(find(query)[0], query).toBe(name);
  });

  it('does not guess wildly', () => {
    expect(find('sun')).not.toContain('Saturn');
    expect(find('xqzvw')).toEqual([]);
  });

  it('looks inside names only from three letters', () => {
    expect(find('m')).not.toContain('Earth'); // "home" holds an m
    expect(find('m')).toContain('Mars');
    expect(find('om')).not.toContain('Earth');
    expect(find('ome')).toContain('Earth');
  });

  it('gives every place in order when nothing is typed', () => {
    for (const query of ['', '  ', '*', 'the ']) expect(find(query)).toEqual(places.map((place) => place.name));
  });
});
