import { Data3DTexture, StorageTexture } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { placedDiscs } from '../src/render/blackhole/BlackHoleLayer';
import { Camera } from '../src/render/Camera';
import { JetLayer } from '../src/render/jet/JetLayer';
import type { Moment } from '../src/render/Layer';
import { volumePictures } from '../src/render/Volume';
import { inSight } from '../src/render/punch/PunchLayer';
import { displacement, move } from '../src/space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { dot, length, scale, type Vec3 } from '../src/space/vec3';
import { searchPlaces } from '../src/ui/search';
import { celestial } from '../src/world/directions';
import { handcrafted, sagittariusA, sun } from '../src/world/handcrafted';
import { flares, lastCrossing, OJ, oj287, ojAxes, ojJet, secondAt, SPLASH, splashLight } from '../src/world/oj287';
import { quasar, quasarJet } from '../src/world/quasar';

/** An orbit, in seconds of the clock. */
const orbit = (OJ.years * 365.25 * 86400) / oj287.faster;

describe('OJ 287', () => {
  const way = displacement(sun.position, oj287.position), sight = scale(way, 1 / length(way));

  it('is where it was measured, found by name, its pole nearly towards us', () => {
    expect(length(way) / MEGAPARSEC).toBeCloseTo(1230, 1);
    expect(dot(sight, celestial(133.70375, 20.10861))).toBeGreaterThan(0.9999999);
    for (const name of ['OJ 287', 'oj287', 'blazar']) expect(searchPlaces(name, handcrafted.places())[0], name).toBe(oj287);
    expect((Math.acos(-dot(oj287.axis, sight)) * 180) / Math.PI).toBeCloseTo(5, 6);
    const [disc] = placedDiscs(handcrafted.places(), sagittariusA).filter((one) => one.place === oj287);
    expect(disc.axes).toEqual(ojAxes);
  });

  it('sends the second hole through the disc twice an orbit, always within it', () => {
    let crossings = 0, last = secondAt(0)[1], least = Infinity, since = -Infinity;
    for (let clock = 0.1; clock < 20 * orbit; clock += 0.1) {
      const at = secondAt(clock), r = length(at);
      expect(r).toBeGreaterThan(OJ.nearest * 0.999);
      expect(r).toBeLessThan(oj287.blackHole.discOuter);
      if (at[1] > 0 !== last > 0) {
        crossings++;
        if (crossings > 1) least = Math.min(least, clock - since);
        since = clock;
        const hit = lastCrossing(clock);
        expect(hit.age).toBeLessThan(0.11);
        expect(hit.at[1]).toBe(0);
      }
      last = at[1];
    }
    // Twice an orbit, and a few more as the orbit turns.
    expect(crossings).toBeGreaterThanOrEqual(40);
    expect(crossings).toBeLessThanOrEqual(46);
    // One splash is over before the next begins.
    expect(least).toBeGreaterThan(SPLASH.over);
  });

  it('brightens each splash once, over at least 2 seconds, and fades it gently', () => {
    let risen = 0, began = 0, most = 0;
    for (let age = 0; age <= SPLASH.over + 1; age += 0.05) {
      const now = splashLight(age), before = splashLight(age - 0.05);
      expect(Math.abs(now - before)).toBeLessThan(0.05);
      if (now > before + 1e-9 && !risen) began++;
      if (now > most) { most = now; risen = 0; } else if (now < before) risen = 1;
      if (now > before) expect(risen).toBe(0);
    }
    expect(began).toBeGreaterThan(0);
    expect(splashLight(2)).toBeLessThan(splashLight(SPLASH.rise));
    expect(splashLight(SPLASH.over)).toBe(0);
  });

  it('always has a fire on the disc, and moves it on without a jump in brightness', () => {
    let last = flares(0);
    for (let clock = 0.05; clock < 3 * orbit; clock += 0.05) {
      const now = flares(clock);
      expect(now[0]!.light + now[1]!.light).toBeGreaterThan(0.45);
      for (const one of now) {
        // What burns at a spot changes gently, also as the newest fire becomes the one before.
        const was = last.filter((other) => length([other.at[0] - one.at[0], 0, other.at[2] - one.at[2]]) < 1e-3)
          .reduce((sum, other) => sum + other.light, 0);
        expect(Math.abs(one.light - was)).toBeLessThan(0.05);
      }
      last = now;
    }
  });

  it('has its own jet close by, and its core glares from far off, as 3C 273 still does', () => {
    const camera = new Camera();
    camera.size.value.set(1920, 1080);
    const blazar = { key: oj287.name, place: oj287, jet: ojJet, share: 1, glares: true as const };
    const layer = new JetLayer({} as never, camera, quasar, quasarJet, { table: new StorageTexture(), noise: new Data3DTexture() }, volumePictures(), [blazar]);
    const at = (place: typeof oj287 | typeof quasar, metres: number) => {
      const pose = { position: move(place.position, [metres, 0, 0]), right: [0, 1, 0] as Vec3, up: [0, 0, 1] as Vec3, forward: [-1, 0, 0] as Vec3, fov: 50 };
      camera.update(pose, false);
      return [layer.update({ pose, visited: [], clock: 10 } as unknown as Moment), layer.shown];
    };
    expect(at(oj287, oj287.arrival.distance * oj287.radius)).toEqual(['show', 'OJ 287']);
    for (const place of [oj287, quasar]) expect(at(place, 1e7 * LIGHT_YEAR)[0]).toBe('show');
  });

  it('hides the second hole behind the first and dims it behind the disc', () => {
    expect(inSight([0, 0, 100], [0, 0, -15])).toBe(0);
    expect(inSight([0, 100, 0], [10, -5, 0])).toBeCloseTo(0.15, 2);
    expect(inSight([0, 100, 0], [10, 5, 0])).toBe(1);
  });
});
