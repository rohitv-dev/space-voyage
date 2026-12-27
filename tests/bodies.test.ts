import { describe, expect, it } from 'vitest';
import { boxAround, character, extent, hidingDisc, phase, pointLight, STARLIGHT, visibleBodies, type PixelLens, type Shown } from '../src/render/bodies/visible';
import type { Pose } from '../src/render/view';
import { GLOW, POINT, SUN, widthOf } from '../src/world/brightness';
import { displacement, move, type Position } from '../src/space/frames';
import { AU, LIGHT_YEAR } from '../src/space/units';
import { add, cross, dot, length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { earth, moon, solar, sun } from '../src/world/handcrafted';
import type { Place } from '../src/world/types';
import { flareAt } from '../src/world/starLook';
import { lens, pixelAngle } from './setup';


function lookFrom(position: Position, forward: Vec3): Pose {
  const right = normalize(cross(forward, Math.abs(forward[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return { position, forward, right, up: cross(right, forward), fov: 50 };
}
/** A camera at a distance in radii, looking straight at a place, or turned away from it by an angle. */
function facing(place: Place, distance: number, out: Vec3 = normalize([0.3, 0.2, 0.9]), turned = 0): Pose {
  const ahead = lookFrom(move(place.position, scale(out, distance * place.radius)), scale(out, -1));
  return lookFrom(ahead.position, add(scale(ahead.forward, Math.cos(turned)), scale(ahead.right, Math.sin(turned))));
}
const only = (place: Place, pose: Pose, view = lens): Shown | undefined => visibleBodies([place], pose, view)[0];
/** Everything a body adds to the picture, in the measure of StarLayer. */
const total = (one: Shown | undefined, place: Place): number => {
  if (!one) return 0;
  const lit = phase(-dot(one.sun, one.toward));
  // A star's small disc is dimmer than its point, so pointLight does not tell it.
  const disc = place.body!.kind === 'star'
    ? STARLIGHT * Math.max(...place.body!.colour) * one.pixels ** 2 : Math.max(...pointLight(place.body!, one.pixels, 0.001 * LIGHT_YEAR, lit));
  return Math.max(...one.light) + one.disc * disc;
};
const planet = (name: string) => solar.places.find((place) => place.name === name)!;

describe('choosing what to draw', () => {
  it('draws the furthest first', () => {
    const out = normalize(displacement(earth.position, moon.position));
    const near = lookFrom(move(moon.position, scale(out, 5 * moon.radius)), scale(out, -1));
    const names = visibleBodies(solar.places, near, lens).map((one) => one.place.name);
    expect(names.slice(-2)).toEqual(['Earth', 'The Moon']);
  });

  it('measures position and size in radii of the body', () => {
    const one = only(earth, facing(earth, 4))!;
    expect(one.distance).toBeCloseTo(4, 9);
    expect(one.pixels * pixelAngle).toBeCloseTo(Math.asin(1 / 4), 9);
    expect(one.spot[0]).toBeCloseTo(960, 6);
    expect(one.spot[1]).toBeCloseTo(540, 6);
    expect(one.disc).toBe(1);
    expect(one.light).toEqual([0, 0, 0]);
    const towardSun = normalize(displacement(earth.position, sun.position));
    expect(dot(one.sun, towardSun)).toBeCloseTo(1, 12);
  });

  it('skips what is behind the camera or beside the picture', () => {
    expect(only(earth, facing(earth, 4))).toBeDefined();
    expect(only(earth, facing(earth, 4, undefined, Math.PI))).toBeUndefined();
    expect(only(earth, facing(earth, 4, undefined, 1.3))).toBeUndefined();
    expect(only(planet('Jupiter'), facing(planet('Jupiter'), 9000, undefined, Math.PI))).toBeUndefined();
  });

  it('keeps a body while its rings or glow still show', () => {
    const saturn = planet('Saturn'), half = Math.atan(lens.scale[0]);
    const beside = (place: Place, reach: number) => only(place, facing(place, 10, undefined, half + Math.asin(reach / 10)));
    expect(extent(saturn.body!)).toBe(2.27);
    expect(beside(saturn, 2)).toBeDefined();
    expect(beside(saturn, 2.6)).toBeUndefined();
    expect(beside(sun, 5)).toBeDefined();
    expect(beside(earth, 2)).toBeUndefined();
  });

  it('covers the whole ball with its box, and the whole screen when close', () => {
    const pose = facing(earth, 6, undefined, 0.5), toward = scale(normalize(displacement(earth.position, pose.position)), -1);
    const box = boxAround(toward, 1 / 6, pose, lens)!, side = normalize(cross(toward, pose.up)), above = cross(side, toward);
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * 2 * Math.PI, edge = Math.asin(1 / 6);
      const ray = add(scale(toward, Math.cos(edge)), scale(add(scale(side, Math.cos(a)), scale(above, Math.sin(a))), Math.sin(edge)));
      const x = dot(ray, pose.right) / dot(ray, pose.forward) / lens.scale[0], y = dot(ray, pose.up) / dot(ray, pose.forward) / lens.scale[1];
      expect(x).toBeGreaterThan(Math.max(-1, box[0]) - 1e-9);
      expect(Math.min(1, x)).toBeLessThan(box[2] + 1e-9);
      expect(y).toBeGreaterThan(box[1]);
      expect(y).toBeLessThan(box[3]);
    }
    expect(only(earth, facing(earth, 1.03))!.discBox).toEqual([-1, -1, 1, 1]);
  });
});

describe('a body that fills the screen', () => {
  const covers = (place: Place, distance: number, turned = 0) => only(place, facing(place, distance, undefined, turned))!.covers;
  /** Radians from the middle of the picture to its corners. */
  const corner = Math.atan(Math.hypot(...lens.scale));
  /** The distance at which a ball, seen straight on, just reaches an angle. */
  const reaching = (angle: number) => 1 / Math.sin(angle);

  it('covers it only once the ball reaches past all four corners', () => {
    expect(covers(earth, reaching(corner * 1.02))).toBe(true);
    expect(covers(earth, reaching(corner * 0.99))).toBe(false);
    expect(covers(moon, 1.03)).toBe(true);
    expect(covers(sun, 1.3)).toBe(true);
  });

  it('keeps a margin of a few pixels', () => expect(covers(earth, reaching(corner + pixelAngle))).toBe(false));

  it('does not cover it when seen off to one side', () => {
    expect(covers(earth, reaching(corner * 1.2))).toBe(true);
    expect(covers(earth, reaching(corner * 1.2), corner * 0.4)).toBe(false);
  });

  it('counts the ball alone, never its rings, air or glow', () => {
    for (const place of [planet('Saturn'), earth, sun]) expect(covers(place, reaching(corner * 0.9))).toBe(false);
  });
});

describe('bodies too small to resolve', () => {
  const at = (place: Place, pixels: number, view = lens) => only(place, facing(place, 1 / Math.sin(pixels * pixelAngle)), view);

  it('carry exactly the light of the disc they replace', () => {
    const lit = 0.7, year = 1e-5 * LIGHT_YEAR;
    const small = pointLight(earth.body!, 1.2, year, lit), large = pointLight(earth.body!, 2.4, year, lit);
    expect((large[0] + 0.0015 / 1.5) / (small[0] + 0.0015 / 1.5)).toBeCloseTo(4, 1);
  });

  it('never jump in brightness between point and disc, or as they fade away', () => {
    for (const place of [earth, moon, sun, planet('Jupiter')]) {
      let before = total(at(place, 4), place);
      // The Sun fades out as the other stars do, over a short stretch of distance, so it needs finer steps.
      const shrink = place === sun ? 0.998 : 0.99;
      for (let pixels = 4; pixels > 1e-9; pixels *= shrink) {
        const now = total(at(place, pixels), place);
        expect(Math.abs(now - before)).toBeLessThan(0.04 * before + 1e-3);
        expect(now).toBeLessThan(before * 1.005 + 1e-9); // and never brighten while shrinking
        before = now;
      }
      expect(before).toBe(0);
    }
  });

  it('look the same on a denser screen', () => {
    const dense: PixelLens = { ...lens, size: [3840, 2160], density: 4 };
    const pose = facing(earth, 1500, normalize(displacement(earth.position, sun.position))); // its day side
    expect(only(earth, pose, dense)!.light[0]).toBeCloseTo(only(earth, pose)!.light[0], 9);
  });

  it('show the Sun as one of the stars, by their rule, until it is lost among them', () => {
    const light = (years: number) => Math.max(0, ...(only(sun, facing(sun, (years * LIGHT_YEAR) / sun.radius))?.light ?? []));
    expect(sun.body!.glow).toEqual({ luminosity: SUN, reach: 64 });
    expect(light(0.01)).toBeCloseTo(40, 1);
    expect(light(50)).toBeCloseTo(0.13 * (SUN / 2500) ** 0.75, 2);
    expect(light(100)).toBeGreaterThan(0.001);
    expect(light(130)).toBe(0);
  });

  it('have room in their box for the widest point', () => {
    const one = only(sun, facing(sun, (0.01 * LIGHT_YEAR) / sun.radius))!;
    expect(one.softness).toBeCloseTo(widthOf(GLOW.most), 9);
    const [left, bottom, right, top] = one.pointBox!;
    expect(((right - left) / 4) * lens.size[0]).toBeGreaterThanOrEqual(POINT.reach * one.softness);
    expect(((top - bottom) / 4) * lens.size[1]).toBeGreaterThanOrEqual(POINT.reach * one.softness);
  });

  it('show planets across the solar system, but not from the stars', () => {
    const lit = (name: string, metres: number) => Math.max(...pointLight(planet(name).body!, planet(name).radius / metres / pixelAngle, metres, 1));
    expect(lit('Jupiter', 5 * AU)).toBeGreaterThan(0.02);
    expect(lit('Neptune', 30 * AU)).toBeGreaterThan(0.0005);
    expect(lit('Jupiter', 0.3 * LIGHT_YEAR)).toBe(0);
  });

  it('stay finite for a camera at the strangest places', () => {
    for (const distance of [1.0001, 1.03, 1e3, 1e10, 1e16]) {
      for (const one of visibleBodies(solar.places, facing(sun, distance), lens)) {
        for (const value of [...one.toward, ...one.sun, ...one.light, one.pixels, one.disc, one.softness, ...one.spot]) expect(Number.isFinite(value)).toBe(true);
        expect(length(one.toward)).toBeCloseTo(1, 9);
      }
    }
  });
});

describe('the character of a world', () => {
  it('gives polar caps to Mars only, and calm bands to all but the giants', () => {
    expect(['Mercury', 'Mars'].map((name) => character(planet(name)))).toEqual([0, 1]);
    expect(character(moon)).toBe(0);
    const [venus, jupiter, saturn, neptune] = ['Venus', 'Jupiter', 'Saturn', 'Neptune'].map((name) => character(planet(name)));
    expect(jupiter).toBeGreaterThan(saturn);
    expect(saturn).toBeGreaterThan(neptune);
    expect(venus).toBeLessThan(0.2);
  });

  it('keeps stars brighter than anything they light', () => expect(STARLIGHT).toBeGreaterThan(4));
});

describe('the disc that hides what lies behind', () => {
  const one = (distance: number, disc: number) => ({ toward: [0, 0, -1], distance, disc }) as unknown as Shown;

  it('is the largest of the balls drawn whole, without their rings or glow', () => {
    expect(hidingDisc([one(10, 1), one(2, 1), one(1.2, 0.5)])?.radius).toBeCloseTo(Math.PI / 6);
  });

  it('is nothing while every ball is still fading in', () => {
    expect(hidingDisc([one(2, 0.99)])).toBeUndefined();
    expect(hidingDisc([])).toBeUndefined();
  });
});

describe("a star's flares", () => {
  it('swell and fade with no flash, however long one watches', () => {
    const look = sun.body!.look!;
    let before = flareAt(look, 5, 0).strength, brightest = 0;
    for (let t = 0.1; t < 7200; t += 0.1) {
      const { strength } = flareAt(look, 5, t);
      expect(Math.abs(strength - before)).toBeLessThan(0.02);
      brightest = Math.max(brightest, strength);
      before = strength;
    }
    expect(brightest).toBeGreaterThan(0.5);
  });
});
