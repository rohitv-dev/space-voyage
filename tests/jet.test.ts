import { Data3DTexture, Texture } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { Lens } from '../src/render/blackhole/lightTable';
import { Camera } from '../src/render/Camera';
import { imagesOf, inShadow, lensFor, type FrontLens } from '../src/render/frontLens';
import { JetLayer, jetsOf, type Source } from '../src/render/jet/JetLayer';
import type { Moment, Visited } from '../src/render/Layer';
import { volumePictures } from '../src/render/Volume';
import { displacement, type Position } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { dot, length, scale } from '../src/space/vec3';
import { RealGalaxies } from '../src/world/catalogue/galaxies';
import type { GalaxyShape } from '../src/world/galaxyShape';
import { sun } from '../src/world/handcrafted';
import { holeOf, holePlace } from '../src/world/holes';
import { homeOf } from '../src/world/home';
import { jetKnots, quasar, quasarJet } from '../src/world/quasar';
import { runawayTrail } from '../src/world/runaway';
import type { Place } from '../src/world/types';
import { loadGalaxies } from './setup';

const real = new RealGalaxies(loadGalaxies());

/** A real galaxy visited, with its hole, as Visits makes it. */
function visit(key: string): Visited & { hole: Place; place: Place } {
  const place = real.place(key) as Place & { galaxy: GalaxyShape }, id = { from: 'catalogue', key } as const;
  const hole = holePlace(place, holeOf(`g:${key}`, place)!);
  return { place, hole, kind: 'galaxy', share: 1, found: { id } as Visited['found'], stars: homeOf(place, id, true) };
}

/** So many light-years from a place, along x. */
const off = ({ position }: Place, lightYears: number): Position => ({
  frame: position.frame,
  offset: [position.offset[0] + (lightYears * LIGHT_YEAR) / position.frame.unit, position.offset[1], position.offset[2]],
});

function makeLayer() {
  const camera = new Camera();
  camera.size.value.set(1920, 1080);
  const layer = new JetLayer({} as never, camera, quasar, quasarJet, { table: new Texture(), noise: new Data3DTexture() } as unknown as Lens, volumePictures());
  const at = (position: Position, visited: readonly Visited[] = []) => {
    const pose = { position, right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], fov: 50 } as const;
    camera.update(pose, false);
    return layer.update({ pose, visited } as unknown as Moment);
  };
  /** What the volume is traced with. */
  const traced = () => {
    const { shape, speed, disc, unit, jetTint, fade, hush, back, knots } = layer as unknown as Record<string, { value: any; image: any }>;
    return [shape.value.toArray(), speed.value, disc.value, unit.value, jetTint.value.toArray(), fade.value, hush.value, back.value, [...knots.image.data]];
  };
  const radius = quasar.radius / LIGHT_YEAR;
  const ofQuasar = [[200000, 0.0055, 1.1 * radius, 0.095], 0.6, 14 * 0.75 * radius, 1, [1, 1, 1], 0, 0, 1, [...jetKnots(273)]];
  return { layer, at, traced, ofQuasar };
}

describe('the jets', () => {
  it("is M87's 13,500 light-years long, 17.2 degrees from our line of sight and towards us, at right angles to its disc", () => {
    const { hole } = visit('NGC4486'), way = displacement(sun.position, hole.position);
    expect(hole.jet!.length).toBe(13500);
    expect(hole.jet!.axes[1]).toEqual(hole.axis);
    const cosine = -dot(hole.jet!.axes[1], scale(way, 1 / length(way)));
    expect((Math.acos(cosine) * 180) / Math.PI).toBeCloseTo(17.2, 2);
  });

  it('takes the nearest, knows it again by its key, and lets go of it', () => {
    const { layer, at, traced, ofQuasar } = makeLayer();
    const m87 = visit('NGC4486');
    expect(at(off(quasar, 235000), [m87])).toBe('show');
    expect([layer.shown, traced()]).toEqual(['g:3c273', ofQuasar]);
    expect(at(off(m87.hole, 100000), [m87])).toBe('show');
    expect(layer.shown).toBe('g:NGC4486');
    const its = traced();
    at(off(m87.hole, 100000), [visit('NGC4486')]); // visited again: new places, the same jet
    const [shape, ...rest] = traced(), [before, ...others] = its;
    expect([layer.shown, rest]).toEqual(['g:NGC4486', others]);
    shape.forEach((value: number, i: number) => expect(value).toBeCloseTo(before[i], 9));
    expect(at(off(m87.hole, 100000))).toBe('rest'); // forgotten
    expect([layer.shown, traced()]).toEqual(['g:3c273', ofQuasar]);
  });

  it("shows Centaurus A's only from inside its galaxy", () => {
    const { at } = makeLayer();
    const cenA = visit('NGC5128'), radius = cenA.place.radius / LIGHT_YEAR;
    expect(at(off(cenA.place, 1.01 * radius), [cenA])).toBe('rest');
    expect(at(off(cenA.place, 0.5 * radius), [cenA])).toBe('show');
  });

  it('takes none near the trail of RBH-1, whose pictures they share', () => {
    const m87 = visit('NGC4486'), beside = { ...m87, hole: { ...m87.hole, position: runawayTrail.position } };
    expect(jetsOf({ key: 'g:3c273' } as Source, [beside])).toHaveLength(1);
    expect(jetsOf({ key: 'g:3c273' } as Source, [m87])).toHaveLength(2);
  });
});

describe('a lens in front', () => {
  const { hole } = visit('NGC4486');
  const lens = (of: Place): FrontLens => ({ hole: of, horizon: of.radius, eye: [10, 0, 0], presence: 1, ball: 0, resolved: 0 });

  it('is the first one given that is not the source of the glare itself', () => {
    expect(lensFor(quasar, undefined, lens(hole))?.hole).toBe(hole);
    expect(lensFor(quasar, lens(quasar), lens(hole))?.hole).toBe(hole);
    expect(lensFor(hole, undefined, lens(hole))).toBeUndefined();
  });

  it("puts the two images of a far point where its light comes from", () => {
    // Traced back from the camera by the path equation, each ray must leave towards the point.
    const escape = (seen: number, distance: number) => {
      let u = 1 / distance, v = (u * Math.sqrt(1 - u)) / Math.tan(seen), phi = 0;
      const h = 1e-4, force = (x: number) => 1.5 * x * x - x;
      for (; u > 0; phi += h) {
        const middle = v + 0.5 * h * force(u);
        u += h * middle;
        v = middle + 0.5 * h * force(u);
      }
      return Math.PI - phi;
    };
    for (const truth of [0.3, 1.5, 2.8]) {
      const images = imagesOf(lens(hole), [-Math.cos(truth), Math.sin(truth), 0], 0);
      images.forEach(({ toward }, i) => {
        const seen = Math.acos(-toward[0]);
        expect(Math.sign(toward[1])).toBe(i ? -1 : 1);
        expect(escape(seen, 10)).toBeCloseTo(i ? -truth : truth, 2);
      });
    }
    // Far off the first is the point itself, at full strength; right behind the hole both fade out.
    const [first, second] = imagesOf({ ...lens(hole), eye: [1e6, 0, 0] }, [-Math.cos(1), Math.sin(1), 0], 0);
    expect(Math.acos(-first.toward[0])).toBeCloseTo(1, 4);
    expect(first.gain).toBeCloseTo(1, 4);
    expect(second.gain).toBeLessThan(1e-6);
    expect(imagesOf(lens(hole), [-1, 0, 0], 0).map(({ gain }) => gain)).toEqual([0, 0]);
    // So far off that the other image is a hair's breadth from the middle.
    for (const { gain } of imagesOf({ ...lens(hole), eye: [3e7, 0, 0] }, [-Math.cos(2.5), Math.sin(2.5), 0], 0)) {
      expect(Number.isFinite(gain)).toBe(true);
    }
  });

  it('hides what lies far behind it in its shadow, and nothing else', () => {
    // The camera is 10 horizon radii along x from the hole, so the hole is towards -x.
    const at = off(hole, (10 * hole.radius) / LIGHT_YEAR);
    expect(inShadow(lens(hole), at, off(hole, -1))).toBe(true);
    expect(inShadow(lens(hole), at, off(hole, 1))).toBe(false);
    expect(inShadow(lens(hole), at, hole.position)).toBe(false);
  });
});
