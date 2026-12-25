import { JupiterMoons } from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { readSpot, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { displacement, move } from '../src/space/frames';
import { AU, KM } from '../src/space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { FASTER, shareAt, turnAt, turnedAxes, wayTo } from '../src/world/clock';
import { celestial, sidesOf } from '../src/world/directions';
import { daphnis, earth, handcrafted, moon, saturn, solar, sun } from '../src/world/handcrafted';
import { moonAt } from '../src/world/moon';
import { orbitTo } from '../src/world/orbiting';
import { ECLIPTIC_POLE, planetAt } from '../src/world/solarSystem';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { step, still, cells } from './setup';

const planet = (name: string) => solar.places.find((place) => place.name === name)!;
const out = (place: Place, voyage: Voyage) => displacement(place.position, voyage.flight.position);
const run = (voyage: Voyage, frames: number) => { for (let i = 0; i < frames; i++) voyage.step(still, step); };
const degrees = (a: Vec3, b: Vec3) => (Math.acos(Math.min(1, dot(normalize(a), normalize(b)))) * 180) / Math.PI;
/** A body's own axes at a time, as they are drawn (BodiesLayer). */
function axesAt(place: Place, time: number) {
  const y = place.axis!, x = sidesOf(y)[0];
  return turnedAxes([x, y, cross(x, y)], place.body!.day!, time);
}

async function begin(): Promise<Voyage> {
  // A shot is measured with the planets at time 0, and an earlier test may have left them elsewhere.
  for (const { orbit } of handcrafted.places()) if (orbit) orbitTo(orbit, 0);
  const voyage = new Voyage(new Space(cells), viewFromShot(shots.earth), earth);
  await voyage.space.settle(voyage.flight.position);
  return voyage;
}

describe('the solar system', () => {
  it('stands at time 0 where it was on 23 December 2026, unturned', async () => {
    await begin();
    const days = (Date.UTC(2026, 11, 23) - Date.UTC(2000, 0, 1, 12)) / 86400000;
    const along = celestial(0, 0), across = cross(ECLIPTIC_POLE, along);
    const ecliptic = (way: Vec3): Vec3 => [dot(way, along), dot(way, across), dot(way, ECLIPTIC_POLE)];
    for (const name of ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']) {
      const way = scale(ecliptic(displacement(sun.position, planet(name).position)), 1 / AU);
      planetAt(name, days).forEach((value, i) => expect(way[i], name).toBeCloseTo(value, 9));
      expect(turnAt(planet(name).body!.day!, 0), name).toBeCloseTo(0, 12);
    }
    const { distance, latitude } = moonAt(days), way = displacement(earth.position, moon.position);
    expect(length(way) / KM).toBeCloseTo(distance, 3);
    expect(90 - degrees(way, ECLIPTIC_POLE)).toBeCloseTo(latitude, 6);
  });

  it('turns: Earth eastwards once a day, Venus and Uranus backwards', () => {
    const day = earth.body!.day! / FASTER;
    expect(day).toBeCloseTo(86.16, 2);
    expect(degrees(axesAt(earth, day)[0], axesAt(earth, 0)[0])).toBeLessThan(0.01);
    const sense = (place: Place) => {
      const quarter = axesAt(place, Math.abs(place.body!.day!) / FASTER / 4)[0];
      return dot(cross(axesAt(place, 0)[0], quarter), place.axis!);
    };
    // The way Earth goes round the Sun.
    expect(sense(earth) * dot(earth.axis!, ECLIPTIC_POLE)).toBeGreaterThan(0.9);
    for (const name of ['Venus', 'Uranus']) expect(sense(planet(name)), name).toBeCloseTo(-1, 9);
  });

  it('has Io where it is at the start, and keeps one face of it to Jupiter', async () => {
    const voyage = await begin(), io = planet('Io'), jupiter = planet('Jupiter');
    const { x, y, z } = JupiterMoons(new Date(Date.UTC(2026, 11, 23))).io;
    const [ra, dec] = [Math.atan2(y, x), Math.asin(z / Math.hypot(x, y, z))].map((angle) => (angle * 180) / Math.PI);
    expect(degrees(displacement(jupiter.position, io.position), celestial(ra, dec))).toBeLessThan(0.5);
    for (let time = 0; time < (1.77 * 86400) / FASTER; time += 10) {
      voyage.setTime(time);
      const way = normalize(displacement(io.position, jupiter.position)), [a, b, c] = axesAt(io, time), m = io.body!.meridian!;
      expect(degrees(way, sub(scale(a, Math.cos(m)), scale(c, Math.sin(m))))).toBeLessThan(0.1);
      expect(dot(way, b)).toBeCloseTo(0, 6);
    }
  });

  it('keeps one face of the Moon to Earth', async () => {
    const voyage = await begin();
    const seen: Vec3[] = [];
    for (let time = 0; time < (27.32 * 86400) / FASTER; time += 20) {
      voyage.setTime(time);
      const way = normalize(displacement(moon.position, earth.position)), [x, y, z] = axesAt(moon, time);
      seen.push([dot(way, x), dot(way, y), dot(way, z)]);
    }
    const middle = seen.reduce(add);
    // As really: it rocks up to 8 degrees to either side and 5 up and down.
    for (const face of seen) expect(degrees(face, middle)).toBeLessThan(10);
  });
});

describe('the great storm', () => {
  it('is Jupiter\u2019s alone, and a flight there from the start finds it lit, a little west of the middle', async () => {
    expect(solar.places.filter((place) => place.body?.storm)).toEqual([planet('Jupiter')]);
    const voyage = await begin(), jupiter = planet('Jupiter'), { latitude, longitude } = jupiter.body!.storm!;
    voyage.flyTo(jupiter);
    for (let i = 0; i < 60 * 60 && voyage.trip; i++) voyage.step(still, step);
    const way = wayTo(jupiter, latitude, longitude, voyage.clock.time);
    expect(degrees(way, out(jupiter, voyage))).toBeLessThan(55);
    expect(degrees(way, displacement(jupiter.position, jupiter.body!.sun!))).toBeLessThan(55);
    expect(dot(way, voyage.flight.right)).toBeLessThan(-0.3); // on the left, and turning comes towards the middle
  });
});

describe('the camera', () => {
  it('goes along with what it is beside, while the planet goes on', async () => {
    for (const place of [earth, moon, planet('Jupiter'), daphnis]) {
      const voyage = await begin();
      if (place !== earth) voyage.jumpTo(place); // Earth: as the game starts
      const before = out(place, voyage), was = displacement(sun.position, place.position);
      run(voyage, 600);
      expect(length(sub(out(place, voyage), before)), place.name).toBeLessThan(0.001);
      expect(length(sub(displacement(sun.position, place.position), was)), place.name).toBeGreaterThan(10000);
    }
  });

  for (const [from, to] of [[earth, moon], [earth, planet('Mars')], [planet('Mars'), earth], [moon, earth], [earth, daphnis], [planet('Mercury'), sun]]) {
    it(`flies from ${from.name} to ${to.name} without a leap`, async () => {
      const voyage = await begin();
      voyage.jumpTo(from);
      voyage.flyTo(to);
      let before = out(to, voyage), moved: Vec3 | undefined, sharpest = 0, fastest = 0, lowest = Infinity;
      for (let i = 0; i < 120 * 60 && voyage.trip; i++) {
        voyage.step(still, step);
        const now = out(to, voyage), movement = sub(now, before);
        if (moved) sharpest = Math.max(sharpest, length(sub(movement, moved)));
        fastest = Math.max(fastest, length(movement));
        [before, moved] = [now, movement];
        for (const one of [from, to]) lowest = Math.min(lowest, length(out(one, voyage)) / one.radius / one.closest);
      }
      expect(voyage.trip).toBeUndefined();
      expect(length(out(to, voyage)) / to.radius / to.arrival.distance).toBeCloseTo(1, 1);
      expect(sharpest).toBeLessThan(0.1 * fastest);
      expect(lowest).toBeGreaterThan(0.999999);
    });
  }

  it('is let go by Earth and taken up again by hand without a leap', async () => {
    const voyage = await begin();
    for (const [way, until] of [[-1, (far: number) => far > 4e10], [1, (far: number) => far < 3e7]] as const) {
      let before = out(earth, voyage), moved: Vec3 | undefined, sharpest = 0, turned = 0, i = 0;
      for (; i < 400 * 60 && !until(length(before)); i++) {
        // Straight away from Earth, and straight back to it, though it has gone on.
        const forward = normalize(scale(before, -1)), right = normalize(cross(forward, voyage.flight.up));
        voyage.flight = { ...voyage.flight, forward, right, up: cross(right, forward) };
        // Gently, so that a sudden hold or release would stand out from the flying itself.
        voyage.step({ ...still, move: [0, 0, 0.1 * way] }, step);
        const now = out(earth, voyage), movement = sub(now, before);
        // Once the throttle has followed the key.
        if (i > 180) sharpest = Math.max(sharpest, length(sub(movement, moved!)) / length(movement));
        if (way < 0) turned = Math.max(turned, degrees(before, now) / step);
        [before, moved] = [now, movement];
      }
      expect(until(length(before))).toBe(true);
      expect(sharpest).toBeLessThan(0.03);
      expect(turned).toBeLessThan(0.5); // degrees a second, as Earth slides aside once let go
      // Well beyond where it lets go, so that it has.
      if (way < 0) expect(length(before)).toBeGreaterThan(2 * earth.orbit!.within);
    }
  });
});

describe('the clock', () => {
  const slowest = 1 / FASTER;

  it('runs at full pace from afar, and at real speed at the ground and by the rings', async () => {
    const voyage = await begin();
    expect(voyage.clock.share).toBe(1);
    for (const place of [earth, saturn]) {
      voyage.jumpTo(place);
      expect(voyage.clock.share, place.name).toBe(1);
      expect(voyage.faster(place)).toBe(FASTER);
    }
    voyage.standBeside(earth, () => viewFromShot({ ...shots.earth, distance: earth.closest }));
    expect(voyage.clock.share).toBeCloseTo(slowest, 9);
    voyage.jumpTo(daphnis);
    expect(voyage.clock.share).toBeCloseTo(slowest, 9);
    voyage.setTime(0);
    voyage.standBeside(daphnis, () => viewFromShot(shots['rings-low']));
    expect(voyage.clock.share).toBeCloseTo(slowest, 9);
  });

  it('eases from one to the other without a step', () => {
    let last = slowest;
    for (let i = 0; i <= 3000; i++) {
      const radii = earth.closest * (10 / earth.closest) ** (i / 3000);
      const share = shareAt(handcrafted.places(), move(earth.position, [radii * earth.radius, 0, 0]));
      expect(share / last).toBeGreaterThan(0.999999);
      expect(share / last).toBeLessThan(1.02);
      last = share;
    }
    expect(last).toBe(1);
  });

  it('comes back with a saved spot, and stays as it was if the spot is refused', async () => {
    const voyage = await begin();
    run(voyage, 40 * 60);
    const seen = (one: Voyage) => ({
      offset: out(earth, one), turn: turnAt(earth.body!.day!, one.clock.time), sun: normalize(displacement(earth.position, sun.position)),
    });
    const spot = readSpot(writeSpot(voyage.spot))!, then = seen(voyage);
    expect(spot.time).toBeGreaterThan(39);
    const next = await begin();
    expect(next.restore(spot)).toBe(true);
    const now = seen(next);
    expect(length(sub(now.offset, then.offset))).toBeLessThan(0.001);
    expect(now.turn).toBe(then.turn);
    expect(degrees(now.sun, then.sun)).toBeLessThan(1e-6);

    const where = displacement(sun.position, earth.position);
    // Inside Earth: refused only once the world has been put at its time.
    expect(next.restore({ ...spot, offset: [0, 0, 0], time: 500 })).toBe(false);
    expect(next.clock.time).toBe(spot.time);
    expect(displacement(sun.position, earth.position)).toEqual(where);
  });
});
