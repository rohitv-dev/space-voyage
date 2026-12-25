// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { Data3DTexture } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Camera } from '../src/render/Camera';
import { JetLayer, jetsOf, type Source } from '../src/render/jet/JetLayer';
import type { Moment, Visited } from '../src/render/Layer';
import { volumePictures } from '../src/render/Volume';
import { displacement, type Position } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { dot, length, scale } from '../src/space/vec3';
import { RealGalaxies } from '../src/world/catalogue/galaxies';
import { readGalaxies } from '../src/world/catalogue/read';
import type { GalaxyShape } from '../src/world/galaxyShape';
import { sun } from '../src/world/handcrafted';
import { holeOf, holePlace } from '../src/world/holes';
import { homeOf } from '../src/world/home';
import { jetKnots, quasar, quasarJet } from '../src/world/quasar';
import { runawayTrail } from '../src/world/runaway';
import type { Place } from '../src/world/types';

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const real = new RealGalaxies(readGalaxies(new Uint8Array(file('galaxies.bin')).buffer, JSON.parse(String(file('galaxy-names.json')))));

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
  const layer = new JetLayer({} as never, camera, quasar, quasarJet, new Data3DTexture(), volumePictures());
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
