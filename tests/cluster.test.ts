import { describe, expect, it } from 'vitest';
import { HeartOffer } from '../src/game/heart';
import { nearestSite, sitesOf } from '../src/render/bare/site';
import { gatherStars } from '../src/render/bare/gather';
import { glowOf, centreGlowOf, shadeOf } from '../src/render/cluster/glow';
import { move } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { length, scale } from '../src/space/vec3';
import { GLOW, SUN } from '../src/world/brightness';
import { makeStars, OMEGA_CENTAURI } from '../src/world/cluster';
import { handcrafted, omega, omegaHole, sagittariusA, sunPosition } from '../src/world/handcrafted';
import { searchAll } from '../src/ui/search';
import { whereabouts } from '../src/world/whereabouts';
import { displacement } from '../src/space/frames';

const stars = makeStars(OMEGA_CENTAURI);
const distances = Array.from({ length: stars.luminosity.length }, (_, i) => length([stars.at[3 * i], stars.at[3 * i + 1], stars.at[3 * i + 2]]));
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];

describe('Omega Centauri', () => {
  it('stands where it is measured, and is found by name', () => {
    expect(length(displacement(sunPosition, omega.position)) / LIGHT_YEAR).toBeCloseTo(17700, 0);
    expect(searchAll('omega centauri', handcrafted.places())[0]).toBe(omega);
    expect(searchAll('NGC 5139', handcrafted.places())[0]).toBe(omega);
    expect(omega.heart).toBe(omegaHole);
  });

  it('has the same stars every time, within its edge', () => {
    expect(makeStars(OMEGA_CENTAURI)).toEqual(stars);
    expect(Math.max(...distances)).toBeLessThanOrEqual(OMEGA_CENTAURI.edge);
    expect(stars.luminosity.every((value) => value > 0 && Number.isFinite(value))).toBe(true);
  });

  it('looks as large as measured: half its stars within the half-light radius on the sky', () => {
    const across = median(distances.map((_, i) => Math.hypot(stars.at[3 * i], stars.at[3 * i + 1])));
    expect(across / OMEGA_CENTAURI.halfLight).toBeGreaterThan(0.85);
    expect(across / OMEGA_CENTAURI.halfLight).toBeLessThan(1.2); // King's profile with these radii is a little wider than measured
  });

  it('draws less light than the whole cluster gives', () => {
    // Harris: absolute visual magnitude -10.26.
    const whole = SUN * 10 ** (0.4 * (4.83 + 10.26)), drawn = stars.luminosity.reduce((sum, value) => sum + value, 0);
    expect(drawn / whole).toBeGreaterThan(0.3);
    expect(drawn / whole).toBeLessThan(1);
  });

  it('is a few faint grains from home, and a sky of bright stars within', () => {
    const lights = (eye: number) => distances.map((_, i) => {
      const d = Math.hypot(stars.at[3 * i] - eye, stars.at[3 * i + 1], stars.at[3 * i + 2]);
      return Math.min(GLOW.scale * (stars.luminosity[i] / (d * d)) ** GLOW.power, GLOW.most);
    });
    expect(Math.max(...lights(17700))).toBeLessThan(0.02);
    expect(median(lights(180))).toBeGreaterThan(0.05);
    expect(lights(5).filter((light) => light > 1).length).toBeGreaterThan(10000);
  });

  it('keeps a glow of finite size at any distance', () => {
    for (const distance of [0, 200, 17700, 60000]) {
      const { size, light } = glowOf(OMEGA_CENTAURI, distance, 0.001);
      expect(size).toBeGreaterThanOrEqual(OMEGA_CENTAURI.halfLight);
      expect(light).toBeGreaterThan(0);
      expect(light).toBeLessThanOrEqual(OMEGA_CENTAURI.glow.light * OMEGA_CENTAURI.glow.afar);
    }
  });

  it('closes the eye among its stars only', () => {
    const { halfLight } = OMEGA_CENTAURI;
    expect(shadeOf(OMEGA_CENTAURI, 0)).toBeLessThan(1);
    expect(shadeOf(OMEGA_CENTAURI, omega.arrival.distance * halfLight)).toBe(1);
    expect(shadeOf(OMEGA_CENTAURI, 17700)).toBe(1);
  });

  it('has a white central glow among its stars, and none where a flight ends or at its very middle', () => {
    const { centreGlow } = OMEGA_CENTAURI;
    expect(centreGlowOf(OMEGA_CENTAURI, 0.4 * OMEGA_CENTAURI.halfLight)).toBe(centreGlow.light);
    for (const distance of [0, 0.5, omega.arrival.distance * OMEGA_CENTAURI.halfLight, 17700]) expect(centreGlowOf(OMEGA_CENTAURI, distance)).toBe(0);
    expect(centreGlow.size).toBeLessThan(OMEGA_CENTAURI.core);
  });

  it('has its stars gathered and bent round the hole, which is a candidate', () => {
    const found = nearestSite(sitesOf([]), move(omegaHole.position, [20 * omegaHole.radius, 0, 0]), 1e6)!;
    expect(found.site.hole).toBe(omegaHole);
    expect(found.site.cluster).toBe(omega.cluster);
    expect(found.site.rich).toBeFalsy();
    expect(omegaHole.doubted).toBe(true);
    expect(omegaHole.about).toMatch(/not confirmed/);
    const blocks = omega.cluster!.stars(), centre = omega.cluster!.centre;
    blocks.update(centre, 0, -1);
    const data = new Float32Array(8 * OMEGA_CENTAURI.drawn);
    expect(gatherStars([blocks], centre, [], data).count).toBe(OMEGA_CENTAURI.drawn);
    expect(length([data[0], data[1], data[2]])).toBeLessThanOrEqual(OMEGA_CENTAURI.edge);
  });

  it('offers its hole, not the galaxy\'s, all the way from where a flight ends', () => {
    const ship = (lightYears: number) => ({ flight: { position: move(omega.position, scale([1, 0, 0], lightYears * LIGHT_YEAR)) }, visited: [] });
    const reach = (omega.radius * omega.arrival.distance) / LIGHT_YEAR;
    for (const lightYears of [20, 100, reach]) expect(new HeartOffer().offer(ship(lightYears))?.hole).toBe(omegaHole);
    expect(new HeartOffer().offer(ship(2 * reach))?.hole).toBe(sagittariusA);
  });

  it('names the surroundings among its stars, and its hole only close by', () => {
    const at = (lightYears: number) => move(omega.position, scale([1, 0, 0], lightYears * LIGHT_YEAR));
    expect(whereabouts(handcrafted.places(), at(100))).toBe(omega);
    expect(whereabouts(handcrafted.places(), at(0.01))).toBe(omegaHole);
  });
});
