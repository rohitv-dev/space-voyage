import { Data3DTexture, StorageTexture } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { placedDiscs } from '../src/render/blackhole/BlackHoleLayer';
import { Camera } from '../src/render/Camera';
import { JetLayer } from '../src/render/jet/JetLayer';
import type { Moment } from '../src/render/Layer';
import { volumePictures } from '../src/render/Volume';
import { displacement, move } from '../src/space/frames';
import { LIGHT_YEAR, PARSEC } from '../src/space/units';
import { cross, dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { searchPlaces } from '../src/ui/search';
import { celestial } from '../src/world/directions';
import { handcrafted, sagittariusA, ss433, sun } from '../src/world/handcrafted';
import { discAcross, HELIX_POINTS, jetPoints, jetWay, turnLength, turnsAt } from '../src/world/precession';
import { quasar, quasarJet } from '../src/world/quasar';

const jet = ss433.jet!, precession = jet.precession!;
const degrees = 180 / Math.PI;
const sight = normalize(displacement(sun.position, ss433.position));

describe('SS 433', () => {
  it('is where it was measured, and found by name', () => {
    expect(length(displacement(sun.position, ss433.position)) / PARSEC).toBeCloseTo(5500, 0);
    for (const name of ['SS 433', 'ss433', 'V1343 Aql']) expect(searchPlaces(name, handcrafted.places())[0], name).toBe(ss433);
  });

  it('has its jets 79 degrees from our line of sight, at position angle 100 where they come towards us', () => {
    const axis = jet.axes[1], celestialNorth = celestial(0, 90);
    const north = normalize(sub(celestialNorth, scale(sight, dot(celestialNorth, sight)))), east = cross(north, sight);
    expect(Math.acos(-dot(axis, sight)) * degrees).toBeCloseTo(79, 6);
    expect(Math.atan2(dot(axis, east), dot(axis, north)) * degrees).toBeCloseTo(100, 6);
  });

  it('draws a corkscrew of ballistic gas, one turn about 0.12 light-years long', () => {
    expect(turnLength(precession, jet.speed)).toBeCloseTo(0.1155, 3);
    // Real years of a clock second, and so the light-years the gas goes in it.
    const years = precession.faster / (365.25 * 86400);
    for (const [left, later] of [[0, 100], [300, 250], [1234, 900]]) {
      // Gas that left then, the way the jet pointed, is far out now and still goes that way.
      const then = jetWay(precession, jet.speed, turnsAt(precession, left), 0);
      const now = jetWay(precession, jet.speed, turnsAt(precession, left + later), jet.speed * later * years);
      then.forEach((value, i) => expect(now[i]).toBeCloseTo(value, 9));
      expect(Math.acos(then[1]) * degrees).toBeCloseTo(20, 9);
    }
    // 162.3 days, sped up: about 12 minutes a turn.
    expect((precession.days * 86400) / precession.faster).toBeCloseTo(701, 0);
  });

  it('keeps its disc across the jet', () => {
    const [disc] = placedDiscs(handcrafted.places(), sagittariusA).filter((one) => one.place === ss433);
    for (const clock of [0, 175, 500]) {
      const [x, y, z] = disc.turning!(clock, 0);
      const [a, b, c] = jetWay(precession, jet.speed, turnsAt(precession, clock), 0), [u, v, w] = jet.axes;
      expect(dot(y, u)).toBeCloseTo(a, 9);
      expect(dot(y, v)).toBeCloseTo(b, 9);
      expect(dot(y, w)).toBeCloseTo(c, 9);
      expect(dot(cross(x, y), z)).toBeCloseTo(1, 9);
    }
    expect(discAcross(jet.axes, precession, jet.speed, 0)).toEqual(disc.turning!(0, 0));
  });

  it('has its jets drawn close by and from its arrival, and the quasar keeps its own after', () => {
    const camera = new Camera();
    camera.size.value.set(1920, 1080);
    const source = { key: ss433.name, place: { ...ss433, blackHole: ss433.blackHole! }, jet, share: 1 };
    const layer = new JetLayer({} as never, camera, quasar, quasarJet, { table: new StorageTexture(), noise: new Data3DTexture() }, volumePictures(), [source]);
    const at = (position: typeof ss433.position) => {
      const pose = { position, right: [1, 0, 0] as Vec3, up: [0, 1, 0] as Vec3, forward: [0, 0, -1] as Vec3, fov: 50 };
      camera.update(pose, false);
      return layer.update({ pose, visited: [], clock: 10 } as unknown as Moment);
    };
    for (const metres of [40 * ss433.radius, ss433.arrival.distance * ss433.radius]) {
      expect(at(move(ss433.position, [metres, 0, 0]))).toBe('show');
      expect(layer.shown).toBe('SS 433');
    }
    expect(ss433.arrival.distance * ss433.radius / LIGHT_YEAR).toBeCloseTo(0.75, 1);
    expect(at(move(quasar.position, [235000 * LIGHT_YEAR, 0, 0]))).toBe('show');
    expect(layer.shown).toBe('g:3c273');
    // Nearer than the quasar but too small to show, it leaves the layer to the quasar.
    at(move(ss433.position, [1e5 * LIGHT_YEAR, 0, 0]));
    expect(layer.shown).toBe('g:3c273');
  });

  it('has the points it draws on the corkscrew, from the hole to its end', () => {
    const points = new Float32Array(HELIX_POINTS * 4);
    jetPoints(precession, jet.speed, 0.3, jet.length, points);
    expect([...points.slice(0, 4)].map(Math.abs)).toEqual([0, 0, 0, 0]);
    expect(points[points.length - 1]).toBeCloseTo(jet.length, 6);
    const i = 90, far = points[4 * i + 3], way = jetWay(precession, jet.speed, 0.3, far);
    way.forEach((value, axis) => expect(points[4 * i + axis] / far).toBeCloseTo(value, 6));
  });
});
