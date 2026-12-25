// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { Texture } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { BlackHoleLayer, discsOf } from '../src/render/blackhole/BlackHoleLayer';
import { createNoise } from '../src/render/blackhole/noise';
import { Camera } from '../src/render/Camera';
import type { Moment, Visited } from '../src/render/Layer';
import type { Position } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { RealGalaxies } from '../src/world/catalogue/galaxies';
import { readGalaxies } from '../src/world/catalogue/read';
import type { GalaxyShape } from '../src/world/galaxyShape';
import { sagittariusA } from '../src/world/handcrafted';
import { DRAWN, holeOf, holePlace } from '../src/world/holes';
import { homeOf } from '../src/world/home';
import { quasar, quasarAxes } from '../src/world/quasar';
import { imagineStars } from '../src/world/stars';
import type { Place } from '../src/world/types';

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const real = new RealGalaxies(readGalaxies(new Uint8Array(file('galaxies.bin')).buffer, JSON.parse(String(file('galaxy-names.json')))));

/** A real galaxy visited, with its hole if it is one that is drawn, as Visits makes it. */
function visit(key: string): Visited {
  const place = real.place(key) as Place & { galaxy: GalaxyShape }, id = { from: 'catalogue', key } as const;
  const found = holeOf(`g:${key}`, place), hole = found && DRAWN.includes(found.kind) ? holePlace(place, found) : undefined;
  return { place, hole, kind: 'galaxy', share: 1, found: { id } as Visited['found'], stars: homeOf(place, id, hole && true) };
}

/** So many light-years from a place, along x. */
const off = ({ position }: Place, lightYears: number): Position => ({
  frame: position.frame,
  offset: [position.offset[0] + (lightYears * LIGHT_YEAR) / position.frame.unit, position.offset[1], position.offset[2]],
});

function makeLayer() {
  const camera = new Camera();
  camera.size.value.set(1280, 720);
  const lens = { table: new Texture(), noise: createNoise(7) } as unknown as ConstructorParameters<typeof BlackHoleLayer>[2];
  const layer = new BlackHoleLayer({} as never, camera, lens, imagineStars(4, 1), sagittariusA, [{ key: 'g:3c273', place: quasar, axes: quasarAxes }]);
  const at = (position: Position, visited: readonly Visited[] = []) => {
    const pose = { position, right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], fov: 50 } as const;
    camera.update(pose, false);
    return layer.update({ pose, visited, seconds: 1 } as unknown as Moment);
  };
  /** The uniforms that the disc is drawn with. */
  const drawn = () => {
    const { disc, look, wash, own, count } = layer.pass as unknown as Record<string, { value: { toArray(): number[] } }> & { count: number };
    return { disc: disc.value.toArray(), look: look.value.toArray().slice(0, 2), wash: wash.value.toArray(), own: own.value.toArray(), count };
  };
  return { layer, at, drawn };
}

describe('the holes with discs', () => {
  it('are those of M87, Centaurus A and the Sombrero, of the measured masses, and none of M33 or Andromeda', () => {
    const discs = discsOf([], ['NGC4486', 'NGC5128', 'NGC4594', 'NGC0598', 'NGC0224'].map(visit));
    expect(discs.map((one) => [one.key, one.place.blackHole.solarMasses]))
      .toEqual([['g:NGC4486', 6.5e9], ['g:NGC5128', 5.5e7], ['g:NGC4594', 6.6e8]]);
    for (const { place, axes } of discs) expect(axes![1]).toEqual(place.axis);
  });

  it('shows the nearest, knows it again by its key, and lets go of it', () => {
    const { layer, at, drawn } = makeLayer();
    const m87 = visit('NGC4486'), cenA = visit('NGC5128');
    expect(at(off(m87.hole!, 1), [cenA, m87])).toBe('cover');
    at(off(m87.hole!, 1), [cenA, m87]);
    expect([layer.shown, drawn().count]).toEqual(['g:NGC4486', 2]);
    at(off(m87.hole!, 1), [visit('NGC4486')]); // visited again: new places, the same hole
    expect(drawn().count).toBe(3);
    at(off(cenA.hole!, 1), [cenA, m87]);
    expect([layer.shown, drawn().count, drawn().own[0]]).toEqual(['g:NGC5128', 1, 1]);
    // Forgotten: nothing of it may stay.
    expect(at(off(sagittariusA, 0.001))).toBe('cover');
    expect([layer.shown, drawn().count, drawn().wash, drawn().own]).toEqual(['', 1, [1, 1, 1, 0], [0, 1]]);
  });

  it('glares only inside its galaxy', () => {
    const { at } = makeLayer();
    const m87 = visit('NGC4486'), radius = m87.place.radius / LIGHT_YEAR;
    expect(at(off(m87.place, 1.01 * radius), [m87])).toBe('rest');
    expect(at(off(m87.place, 0.5 * radius), [m87])).toBe('show');
  });

  it('leaves Sagittarius A* and 3C 273 as they were', () => {
    const { at, drawn } = makeLayer();
    at(off(sagittariusA, 0.001));
    expect([drawn().disc, drawn().look]).toEqual([[3, 12.3, 0.045, 0.26], [sagittariusA.blackHole.brightness, sagittariusA.blackHole.dopplerStrength]]);
    at(off(quasar, 0.001));
    expect([drawn().disc, drawn().look, drawn().wash, drawn().own]).toEqual([[3, 14, 0.06, 1], [0.8, 2], [1, 1, 1, 0], [0, 1]]);
  });
});
