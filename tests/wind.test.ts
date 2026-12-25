import { Data3DTexture, Texture } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { arrivalAt } from '../src/flight/flyTo';
import type { Lens } from '../src/render/blackhole/lightTable';
import { Camera } from '../src/render/Camera';
import { JetLayer } from '../src/render/jet/JetLayer';
import type { Moment, Visited } from '../src/render/Layer';
import { volumePictures } from '../src/render/Volume';
import { windShare } from '../src/render/wind/share';
import { traceWind } from '../src/render/wind/wind.wgsl';
import { displacement, move, type Position } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { searchAll } from '../src/ui/search';
import { celestial } from '../src/world/directions';
import { crab, handcrafted, sun, sunPosition, winds } from '../src/world/handcrafted';
import { quasar, quasarJet } from '../src/world/quasar';
import { runawayTrail } from '../src/world/runaway';
import { whereabouts } from '../src/world/whereabouts';
import { WISP_PERIOD } from '../src/world/wind';

const vela = winds.find((place) => place.name === 'Vela pulsar')!;

const degrees = 180 / Math.PI;
const way = displacement(sunPosition, crab.position), sight = normalize(way);
/** North and east on the sky at the Crab. */
const north = normalize(sub(celestial(83.633, 22.024), celestial(83.633, 22.014)));
const east = normalize(sub(celestial(83.643, 22.014), celestial(83.633, 22.014)));
/** Degrees from north through east of a direction, as it lies on the sky. */
const positionAngle = (v: Vec3) => (Math.atan2(dot(v, east), dot(v, north)) * degrees + 360) % 360;

const PIXEL = (2 * Math.tan(25 / degrees)) / 1080;
const off = (lightYears: number): Position => move(crab.position, scale(sight, -lightYears * LIGHT_YEAR));

describe('the Crab\'s cloud', () => {
  const [x, y, z] = crab.wind.axes;

  it('has its rings at their measured sizes and tilt, seen from the Sun', () => {
    [15.6, 41.33].forEach((arcseconds, i) => {
      const { radius } = crab.wind.rings[i];
      // Points round the ring, as arcseconds from the star on the sky.
      const seen = Array.from({ length: 720 }, (_, k) => {
        const a = (k / 720) * 2 * Math.PI;
        const to = add(way, scale(add(scale(x, Math.cos(a)), scale(z, Math.sin(a))), radius * LIGHT_YEAR));
        const aside = sub(normalize(to), sight);
        return { away: length(aside) * degrees * 3600, angle: positionAngle(aside) };
      });
      const widest = seen.reduce((a, b) => (b.away > a.away ? b : a)), narrowest = seen.reduce((a, b) => (b.away < a.away ? b : a));
      expect(widest.away / arcseconds).toBeCloseTo(1, 2);
      expect(narrowest.away / widest.away).toBeCloseTo(Math.cos(61 / degrees), 2);
      expect(widest.angle % 180).toBeCloseTo((124 + 90) % 180, 0);
    });
  });

  it('sends its long jet towards us, to the lower left, curling south', () => {
    expect(y).toEqual(crab.neutronStar!.axis);
    expect(dot(y, sight)).toBeLessThan(0);
    expect(positionAngle(y)).toBeCloseTo(124, 0);
    expect(dot(x, north)).toBeLessThan(-0.5);
    expect(dot(x, y)).toBeCloseTo(0, 9);
    expect(length(cross(x, y))).toBeCloseTo(1, 9);
    expect(dot(z, cross(x, y))).toBeCloseTo(1, 9);
  });

  it('is where a flight ends, seen from the side of the Sun with north up, and named there', () => {
    const from = { position: sunPosition, velocity: [0, 0, 0], drive: [0, 0, 0], forward: sight, up: north, right: east, fov: 50, turning: 0 } as const;
    const end = arrivalAt(crab, from), back = displacement(crab.position, end.position);
    expect(length(back) / LIGHT_YEAR).toBeCloseTo(5, 6);
    expect(dot(normalize(back), sight)).toBeCloseTo(-1, 6);
    expect(dot(end.up, north)).toBeCloseTo(1, 4);
    expect(whereabouts(handcrafted.places(), end.position)).toBe(crab);
  });

  it('shows close by and not at all from home', () => {
    expect(windShare(crab, sun.position, PIXEL)).toBe(0);
    expect(windShare(crab, off(5), PIXEL)).toBe(1);
    // The trail and 3C 273's jet, which use the same pictures, are very far from it.
    for (const other of [runawayTrail, quasar]) expect(length(displacement(other.position, crab.position))).toBeGreaterThan(1e9 * LIGHT_YEAR);
  });

  it('is never drawn beside a jet, not even one near enough to see', () => {
    const camera = new Camera();
    camera.size.value.set(1920, 1080);
    const layer = new JetLayer({} as never, camera, quasar, quasarJet, { table: new Texture(), noise: new Data3DTexture() } as unknown as Lens, volumePictures());
    const hole = { ...crab, position: off(20000), radius: 1e10, wind: undefined, jet: { ...quasarJet, length: 5000 }, blackHole: { ...quasar.blackHole } };
    const visit = { place: crab, hole, stars: { key: 'g:test' }, share: 1, kind: 'galaxy' } as unknown as Visited;
    const at = (position: Position) => {
      const pose = { position, right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], fov: 50 } as const;
      camera.update(pose, false);
      return layer.update({ pose, visited: [visit] } as unknown as Moment);
    };
    expect(at(off(30000))).toBe('show');
    expect(at(off(5))).toBe('rest');
  });

  it('never flashes: time only drifts the noise, slowly, and it comes round without a jump', () => {
    interface Code { code: string; functionNode?: Code }
    const made = traceWind as unknown as Code, shader = made.functionNode ?? made;
    const body = shader.code.slice(shader.code.indexOf('{')).replace(/\/\/.*$/gm, '');
    // Time, and the drift made of it, only say where noise is read: nothing brightens or dims by them.
    const timed = body.split('\n').filter((line) => /\b(phase|drift)\b/.test(line));
    expect(timed.length).toBeGreaterThan(0);
    // q is such a place too: the veil's noise is read there.
    for (const line of timed) if (!/^(let drift = phase;$|q = vec3f\()/.test(line.trim())) expect(line).toContain('textureSampleLevel');
    // Whole turns of the noise, which repeats, so that the end of a period looks as its start.
    for (const [, times] of body.matchAll(/([\d.]+) \* (?:phase|drift)\b/g)) expect(Number(times) % 1).toBe(0);
    expect(WISP_PERIOD).toBeGreaterThanOrEqual(30);
  });

  it('is found by name, and says what is measured and that it does not flash', () => {
    for (const name of ['Crab pulsar', 'Crab Nebula', 'PSR B0531+21']) expect(searchAll(name, handcrafted.places())[0]).toBe(crab);
    for (const words of ['turns 30 times a second.', 'shown steady, without flashing', 'measured', 'imagined']) expect(crab.about).toContain(words);
  });
});

describe('Vela\'s cloud', () => {
  const [, axis, z] = vela.wind.axes;
  const home = displacement(sunPosition, vela.position), toStar = normalize(home);

  it('has two arcs of the measured size, one above and one below the equator', () => {
    const [first, second] = vela.wind.rings;
    // Arcseconds across at the measured distance.
    const seen = (lightYears: number) => ((lightYears * LIGHT_YEAR) / length(home)) * degrees * 3600;
    expect(seen(first.radius)).toBeCloseTo(21.25, 1);
    expect(seen(second.radius)).toBeCloseTo(21.25, 1);
    expect(seen(first.height - second.height)).toBeCloseTo(11.6, 1);
  });

  it('is brighter and whole on the side towards home, with its long jet leading away and its short one towards us', () => {
    expect(dot(axis, toStar)).toBeLessThan(0);
    expect(dot(scale(z, vela.wind.near), toStar)).toBeLessThan(0);
    expect(vela.wind.jet.toward).toBe(-1);
    expect(vela.wind.jet.back).toBeLessThan(vela.wind.jet.length / 3);
    expect(vela.wind.jet.length).toBe(0.7);
  });

  it('is where a flight ends, named there, and fades in only well on the way', () => {
    const end = displacement(vela.position, sun.position);
    const near = move(vela.position, scale(normalize(end), vela.wind.arrival * LIGHT_YEAR));
    expect(vela.arrival.distance * vela.radius).toBeCloseTo(vela.wind.arrival * LIGHT_YEAR, -3);
    expect(whereabouts(handcrafted.places(), near)).toBe(vela);
    expect(windShare(vela, sun.position, PIXEL)).toBe(0);
    expect(windShare(vela, near, PIXEL)).toBe(1);
  });

  it('is never drawn with the Crab\'s: they are too far apart for both to show', () => {
    expect(winds).toHaveLength(2);
    expect(windShare(crab, vela.position, PIXEL)).toBe(0);
    expect(windShare(vela, crab.position, PIXEL)).toBe(0);
  });

  it('is found by name, and says what is measured', () => {
    for (const name of ['Vela pulsar', 'PSR B0833-45']) expect(searchAll(name, handcrafted.places())[0]).toBe(vela);
    for (const words of ['turns 11 times a second.', 'shown steady, without flashing', 'gas speed of its arcs', 'imagined']) expect(vela.about).toContain(words);
  });
});
