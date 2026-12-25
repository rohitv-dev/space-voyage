import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { Carry } from '../src/game/carry';
import { Voyage } from '../src/game/Voyage';
import { displacement, move } from '../src/space/frames';
import { AU, KM, PARSEC } from '../src/space/units';
import { cross, dot, length, normalize, scale, sub } from '../src/space/vec3';
import { searchAll } from '../src/ui/search';
import { earth, handcrafted, sun, ztf, ztfCool, ztfHot } from '../src/world/handcrafted';
import { shareAt } from '../src/world/clock';
import { ZTF } from '../src/world/closePair';
import { nearest } from '../src/world/nearest';
import { orbitTo } from '../src/world/orbiting';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { whereabouts } from '../src/world/whereabouts';
import { cells, still } from './setup';

const setTime = (time: number) => { orbitTo(ztfHot.orbit!, time); orbitTo(ztfCool.orbit!, time); };
/** From the hot star to the cool one. */
const between = (time: number) => { setTime(time); return displacement(ztfHot.position, ztfCool.position); };
const toSun = () => normalize(displacement(ztf.position, sun.position));

describe('ZTF J1539+5027', () => {
  it('stands where it is measured, and only the pair is listed and found', () => {
    expect(length(displacement(sun.position, ztf.position)) / PARSEC).toBeCloseTo(2340, 1);
    expect(searchAll('ZTF J1539', handcrafted.places())[0]).toBe(ztf);
    expect([ztfHot.listedWithin, ztfCool.listedWithin]).toEqual([0, 0]);
    expect(ZTF.separation / KM).toBeCloseTo(78045, -2);
  });

  it('goes round in 414.8 real seconds about the common middle', () => {
    const start = between(0);
    expect(length(start)).toBeCloseTo(ZTF.separation, -3);
    expect(length(sub(between(ZTF.period), start)) / ZTF.separation).toBeLessThan(1e-6);
    expect(length(sub(between(ZTF.period / 2), start)) / ZTF.separation).toBeCloseTo(2, 6);
    setTime(100);
    const off = (star: Place) => length(displacement(ztf.position, star.position));
    expect(off(ztfHot) * 0.61).toBeCloseTo(off(ztfCool) * 0.21, -3);
    // At its middle the clock is at full pace, where a second of play is a second.
    expect(shareAt(handcrafted.places(), ztf.position)).toBe(1);
    setTime(0);
  });

  it('eclipses as seen from the Sun, the hot star wholly', () => {
    let least = Infinity;
    for (let i = 0; i < 4000; i++) {
      const apart = between((i / 4000) * ZTF.period);
      // With the cool one in front.
      if (dot(apart, toSun()) > 0) least = Math.min(least, length(cross(apart, toSun())));
    }
    expect(least / ZTF.separation).toBeCloseTo(Math.cos((ZTF.inclination * Math.PI) / 180), 3);
    expect(least + ztfHot.radius).toBeLessThan(ztfCool.radius);
    setTime(0);
  });

  it('names the pair from where a flight ends, and a star only close by', () => {
    const places = handcrafted.places();
    for (const time of [0, 100, 200, 300]) {
      setTime(time);
      const end = move(ztf.position, scale(toSun(), ztf.arrival.distance * ztf.radius));
      expect(whereabouts(places, end)).toBe(ztf);
      expect(nearest(places, end)).toBe(ztf);
      for (const star of [ztfHot, ztfCool]) {
        const close = move(star.position, scale(star.axis!, star.arrival.distance * star.radius));
        expect(whereabouts(places, close)).toBe(star);
        expect(nearest(places, close)).toBe(star);
      }
    }
    setTime(0);
  });

  it('lets each star be pointed at from where a flight to the pair ends', () => {
    const voyage = new Voyage(new Space(cells), viewFromShot(shots.earth), earth);
    voyage.jumpTo(ztf);
    // Not at a quarter turn or three, when one hides the other.
    for (const time of [0, 50, 207, 260]) {
      voyage.setTime(time);
      for (const star of [ztfHot, ztfCool]) {
        const way = normalize(displacement(voyage.flight.position, star.position));
        expect(voyage.pointedAt(way, 0.005)?.name, `${star.name} at ${time}`).toBe(star.name);
      }
    }
    setTime(0);
  });

  it('does not take a camera at its middle along with a star', () => {
    for (const time of [0, 100, 200, 300]) {
      setTime(time);
      const carry = new Carry();
      carry.snap(handcrafted.places(), ztf.position);
      expect(carry.holding).toBeUndefined();
    }
    setTime(0);
  });

  it('is flown to, stands there while the stars go round, and each star is flown to and kept beside', () => {
    const voyage = new Voyage(new Space(cells), viewFromShot(shots.earth), earth);
    const fly = (goal: Place) => {
      voyage.flyTo(goal);
      for (let i = 0; i < 60 * 200 && voyage.trip; i++) voyage.step(still, 1 / 60);
      expect(voyage.trip, goal.name).toBeUndefined();
      expect(voyage.distance(goal) / goal.arrival.distance, goal.name).toBeCloseTo(1, 1);
    };
    const stay = (seconds: number, each: () => void) => {
      for (let i = 0; i < 60 * seconds; i++) { voyage.step(still, 1 / 60); if (i % 60 === 0) each(); }
    };
    fly(ztf);
    stay(10, () => {}); // the last of its own motion
    const from = displacement(ztf.position, voyage.flight.position);
    stay(ZTF.period, () => expect(length(sub(displacement(ztf.position, voyage.flight.position), from)) / AU).toBeLessThan(1e-6));
    for (const star of [ztfCool, ztfHot, ztfCool]) {
      fly(star);
      stay(ZTF.period, () => expect(voyage.distance(star) / star.arrival.distance).toBeCloseTo(1, 1));
    }
    fly(ztf);
    setTime(0);
  }, 60_000);
});
