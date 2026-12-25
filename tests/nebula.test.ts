import { describe, expect, it } from 'vitest';
import { visibleBodies, type PixelLens } from '../src/render/bodies/visible';
import { nebulaShare } from '../src/render/nebula/share';
import type { Nebulous } from '../src/world/types';
import type { Pose } from '../src/render/view';
import { displacement, move } from '../src/space/frames';
import { AU, LIGHT_YEAR, PARSEC } from '../src/space/units';
import { cross, dot, length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { searchPlaces } from '../src/ui/search';
import { RealStars } from '../src/world/catalogue/stars';
import { celestial } from '../src/world/directions';
import { placedDiscs } from '../src/render/blackhole/BlackHoleLayer';
import { FADES, sitesOf } from '../src/render/bare/site';
import { glimpse, glimpseHole } from '../src/world/glimpse17775';
import { sagittariusA } from '../src/world/handcrafted';
import { apepCloud, apepPlaces, pdsCloud, pdsStar, pdsPlaces, waspCloud, waspPlanet, pillarsCloud, eta, etaPlaces, handcrafted, nebulae, rectangle, sun } from '../src/world/handcrafted';
import { RealGalaxies } from '../src/world/catalogue/galaxies';
import { PERSEUS_METRES, perseusWeb } from '../src/world/perseus';
import { nebulaAxes } from '../src/world/nebula';
import { orbitTo } from '../src/world/orbiting';
import { WASP } from '../src/world/wasp12';
import { whereabouts } from '../src/world/whereabouts';
import { loadGalaxies, loadStars } from './setup';

const sight = (to: Vec3) => scale(to, 1 / length(to));
/** From this far off a place, on the side of the Sun, looking at it. */
function from(place: typeof eta, metres: number): Pose {
  const way = place.arrival.way!, forward = scale(way, -1), right = normalize(cross(forward, [0, 1, 0]));
  return { position: move(place.position, scale(way, metres)), right, forward, up: cross(right, forward), fov: 50 };
}
const lens: PixelLens = { scale: [0.83, 0.47], size: [1920, 1080], density: 1 };

describe('the nebulae', () => {
  const stars = new RealStars(loadStars());

  it('stand where they are measured, and are found by name', () => {
    const way = displacement(sun.position, eta.position);
    expect(length(way) / PARSEC).toBeCloseTo(2350, 0);
    expect(dot(sight(way), celestial(161.265, -59.685))).toBeGreaterThan(0.999999);
    for (const name of ['Eta Carinae', 'homunculus', 'HD 93308']) expect(searchPlaces(name, handcrafted.places())[0], name).toBe(eta);
    // The nearer pole leans 41 degrees from the way to us.
    expect((Math.acos(-dot(eta.axis!, sight(way))) * 180) / Math.PI).toBeCloseTo(41, 6);
  });

  it('has the Red Rectangle seen nearly from the side', () => {
    const way = displacement(sun.position, rectangle.position);
    expect(length(way) / PARSEC).toBeCloseTo(710, 0);
    expect(dot(sight(way), celestial(94.9926, -10.6374))).toBeGreaterThan(0.999999);
    for (const name of ['Red Rectangle', 'HD 44179']) expect(searchPlaces(name, handcrafted.places())[0], name).toBe(rectangle);
    expect((Math.acos(-dot(rectangle.axis!, sight(way))) * 180) / Math.PI).toBeCloseTo(85, 6);
  });

  it('has Apep, its hole facing where it is seen to', () => {
    const way = displacement(sun.position, apepCloud.position);
    expect(length(way) / PARSEC).toBeCloseTo(2400, 0);
    expect(dot(sight(way), celestial(240.2104, -51.7125))).toBeGreaterThan(0.999999);
    for (const name of ['Apep', 'WR 70-16']) expect(searchPlaces(name, handcrafted.places())[0], name).toBe(apepCloud);
    // The hole is a unit way, 55 degrees from the way to us, in the nebula's own axes.
    const { axes, numbers: [, , cut] } = (apepCloud as Nebulous).nebula;
    const world = [0, 1, 2].map((i) => axes[0][i] * cut[0] + axes[1][i] * cut[1] + axes[2][i] * cut[2]) as unknown as Vec3;
    expect(length(world)).toBeCloseTo(1, 9);
    expect((Math.acos(-dot(world, sight(way))) * 180) / Math.PI).toBeCloseTo(55, 6);
    for (const star of apepPlaces.slice(1)) expect(length(displacement(apepCloud.position, star.position))).toBeLessThan(0.05 * apepCloud.radius);
  });

  it('has the hole of GLIMPSE-17775 drawn alone, within its cocoon', () => {
    for (const name of ['GLIMPSE-17775', 'black hole star']) expect(searchPlaces(name, handcrafted.places())[0], name).toBe(glimpse);
    const disc = placedDiscs(handcrafted.places(), sagittariusA).find((one) => one.key === glimpseHole.name)!;
    expect(disc).toMatchObject({ over: true, shrouded: true });
    expect(sitesOf([], handcrafted.places()).some((site) => site.hole === glimpseHole)).toBe(false);
    // Its disc fades in only once inside the cocoon.
    expect(FADES * glimpseHole.radius).toBeLessThan(glimpse.radius);
    // Away from the hole the cloud names the surroundings.
    expect(whereabouts(handcrafted.places(), move(glimpse.position, [0.5 * glimpse.radius, 0, 0]))).toBe(glimpse);
  });

  it('has PDS 70 with its planets where they are seen', () => {
    const way = sight(displacement(sun.position, pdsCloud.position));
    expect(length(displacement(sun.position, pdsCloud.position)) / PARSEC).toBeCloseTo(113.06, 2);
    expect(searchPlaces('PDS 70', handcrafted.places())[0]).toBe(pdsCloud);
    const north = normalize(cross(cross(way, celestial(0, 90)), way)), east = cross(north, way);
    const { axes: [x, , z], numbers: [, , [, bx, bz], [cx, cz]] } = (pdsCloud as Nebulous).nebula;
    [[20.8, 155, bx, bz], [34.3, 283, cx, cz]].forEach(([au, angle, across, along], i) => {
      const to = displacement(pdsStar.position, pdsPlaces[2 + i].position);
      expect(length(to) / AU).toBeCloseTo(au, 3);
      // Seen from home at its position angle.
      expect((Math.atan2(dot(to, east), dot(to, north)) * 180) / Math.PI).toBeCloseTo(angle > 180 ? angle - 360 : angle, 3);
      // The cloud has it in the same spot, in its own lengths.
      for (const k of [0, 1, 2]) expect((across * x[k] + along * z[k]) * pdsCloud.radius).toBeCloseTo(to[k], -4);
    });
  });

  it('turns the gas of WASP-12b with its planet', () => {
    expect(length(displacement(sun.position, waspCloud.position)) / PARSEC).toBeCloseTo(427, 2);
    expect(searchPlaces('WASP-12b', handcrafted.places())[0]).toBe(waspPlanet);
    const year = (WASP.days * 86400) / WASP.faster;
    for (const time of [0, 0.25 * year, 0.6 * year]) {
      orbitTo(waspPlanet.orbit!, time);
      const [x, y, z] = nebulaAxes((waspCloud as Nebulous).nebula, waspCloud.position);
      const way = displacement(waspCloud.position, waspPlanet.position);
      expect(dot(x, way)).toBeCloseTo(waspCloud.radius, -2);
      // The planet moves towards -z, which is where the stream bends to.
      orbitTo(waspPlanet.orbit!, time + 0.001 * year);
      expect(dot(z, displacement(waspCloud.position, waspPlanet.position))).toBeLessThan(0);
      expect(dot(y, waspPlanet.axis!)).toBeCloseTo(1, 9);
    }
    orbitTo(waspPlanet.orbit!, 0);
  });

  it('has the Pillars of Creation seen as photographed', () => {
    const way = sight(displacement(sun.position, pillarsCloud.position));
    expect(searchPlaces('Pillars of Creation', handcrafted.places())[0]).toBe(pillarsCloud);
    const { axes: [x, y, z] } = (pillarsCloud as Nebulous).nebula;
    // x to the right of one looking from home, north up, z back towards home.
    expect(dot(z, way)).toBeCloseTo(-1, 9);
    expect(dot(x, normalize(cross(way, y)))).toBeCloseTo(1, 9);
    // Turned as the picture is: north 35 degrees from its top.
    expect(dot(y, celestial(0, 90))).toBeCloseTo(0.795, 2);
  });

  it('wraps its threads round the catalogue galaxy of Perseus A, which is listed once', () => {
    const galaxies = new RealGalaxies(loadGalaxies()), galaxy = galaxies.place('NGC1275');
    expect(length(displacement(galaxy.position, perseusWeb.position))).toBeLessThan(0.001 * galaxy.radius);
    expect(length(displacement(sun.position, perseusWeb.position)) / PERSEUS_METRES).toBeCloseTo(1, 9);
    expect(searchPlaces('Perseus A', handcrafted.places())).not.toContain(perseusWeb);
    expect(galaxies.featured.map((one) => one.name)).toContain('Perseus A');
    expect(galaxy.about).toContain('Threads of glowing gas');
  });

  it('are not drawn a second time as catalogue stars', () => {
    expect([...stars.catalogue.hd].includes(93308)).toBe(false);
    expect([...stars.catalogue.hip].includes(30089)).toBe(false);
  });

  it('rest from home, where each is a point, and show as clouds from where a flight ends', () => {
    const pixel = (2 * 0.47) / 1080;
    for (const nebula of nebulae) {
      expect(nebulaShare(nebula, sun.position, pixel)).toBe(0);
      expect(nebulaShare(nebula, from(nebula, nebula.arrival.distance * nebula.radius).position, pixel)).toBe(1);
      expect(visibleBodies([nebula], from(nebula, nebula.arrival.distance * nebula.radius), lens)).toHaveLength(0);
    }
    const [point] = visibleBodies([eta], from(eta, 5000 * LIGHT_YEAR), lens);
    expect(point.light.every(Number.isFinite)).toBe(true);
    expect(Math.max(...point.light)).toBeGreaterThan(0);
  });

  it('names the surroundings inside', () => {
    expect(whereabouts(handcrafted.places(), move(eta.position, [0.5 * eta.radius, 0, 0]))).toBe(eta);
  });

  it('keeps the two stars of Eta Carinae well inside its lobes', () => {
    for (const star of etaPlaces.slice(1)) expect(length(displacement(eta.position, star.position))).toBeLessThan(0.01 * eta.radius);
  });
});
