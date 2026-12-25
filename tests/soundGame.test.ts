import { describe, expect, it } from 'vitest';
import { startFlight } from '../src/flight/flight';
import { arrivalAt } from '../src/flight/flyTo';
import { readMood } from '../src/sound/read';
import { viewFromShot, shots } from '../src/debug/shots';
import { displacement, move, type Position } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { scale } from '../src/space/vec3';
import { SoundChoice } from '../src/ui/SoundChoice';
import { keyAction } from '../src/ui/keys';
import { boötesVoid, cygnusX1, earth, handcrafted, hde226868, milkyWay, neutronPlaces, sagittariusA } from '../src/world/handcrafted';
import { companionOf } from '../src/world/imaginedHoles';
import type { Place } from '../src/world/types';

const places = handcrafted.places();
const from = startFlight(viewFromShot(shots.earth), earth);
const at = (position: Position) => readMood(places, position, 0, false);
/** Where a flight there ends. */
const by = (place: Place) => at(arrivalAt(place, from).position);

describe('what the sound reads of the game', () => {
  it('knows where one is, and what is near', () => {
    expect(by(earth)).toMatchObject({ scale: 'system', near: 'star' });
    expect(by(sagittariusA)).toMatchObject({ scale: 'stars', near: 'blackHole', closeness: 1 });
    for (const place of neutronPlaces) {
      // One fed by a companion star is in that star's system.
      expect(by(place)).toMatchObject({ scale: place.companion ? 'system' : 'stars', near: 'neutronStar', closeness: 1, turn: place.neutronStar.turn });
    }
    expect(at(move(milkyWay.position, [0, 1e6 * LIGHT_YEAR, 0]))).toMatchObject({ scale: 'galaxies', near: 'none', closeness: 0 });
    expect(at(boötesVoid.position)).toMatchObject({ scale: 'void', near: 'none' });
  });

  it('hears a small black hole over the far larger star that circles it', () => {
    const reached = arrivalAt(cygnusX1, from).position;
    expect(at(reached)).toMatchObject({ near: 'blackHole', closeness: 1 });
    const off = displacement(cygnusX1.position, reached);
    const [farther, farthest] = [100, 1000].map((times) => at(move(cygnusX1.position, scale(off, times))));
    expect([farther.near, farthest.near]).toEqual(['blackHole', 'blackHole']);
    expect(farther.closeness).toBeLessThan(0.8);
    expect(farthest.closeness).toBeLessThan(farther.closeness);
    expect(by(hde226868)).toMatchObject({ near: 'star' });

    let pair: ReturnType<typeof companionOf>;
    for (let seed = 0; !pair; seed++) pair = companionOf(seed, hde226868);
    const { star, hole } = pair;
    const there = arrivalAt(hole, from).position;
    expect(readMood([star, hole], there, 0, false)).toMatchObject({ near: 'blackHole', closeness: 1 });
  });

  it('swells at warp by hand, without coming and going', () => {
    const flying = (speed: number, was: boolean) => readMood(places, from.position, speed, false, was).flying;
    expect([flying(1e7, false), flying(5e8, false), flying(2e9, false)]).toEqual([false, false, true]);
    expect([flying(5e8, true), flying(1e8, true)]).toEqual([true, false]);
  });

  it('gives a speed of 0 to 1 that rises with the warp', () => {
    const speeds = [0, 1e3, 1e8, 1e12, 1e17, 1e23].map((speed) => readMood(places, from.position, speed, true).speed);
    expect(speeds[0]).toBe(0);
    expect(speeds.at(-1)).toBe(1);
    expect([...speeds].sort((a, b) => a - b)).toEqual(speeds);
  });
});

describe('the wish for sound', () => {
  it('is on until turned off, and remembered', () => {
    const kept = new Map<string, string>();
    const storage = () => ({ getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } });
    const first = new SoundChoice(storage);
    let told = 0;
    first.listen(() => told++);
    expect(first.on).toBe(true);
    first.toggle();
    expect([first.on, told, new SoundChoice(storage).on]).toEqual([false, 1, false]);
  });

  it('works where nothing can be stored', () => {
    const choice = new SoundChoice(() => { throw new Error('blocked'); });
    choice.toggle();
    expect(choice.on).toBe(false);
  });

  it('is switched by V', () => {
    expect(keyAction({ code: 'KeyV', repeat: false, ctrlKey: false, metaKey: false, altKey: false })).toBe('sound');
  });
});
