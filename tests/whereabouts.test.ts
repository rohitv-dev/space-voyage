import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { startFlight } from '../src/flight/flight';
import { displacement, move, type Position } from '../src/space/frames';
import { AU, LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { add, length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { boötesVoid, earth, handcrafted, milkyWay, milkyWayFrame, sagittariusA, sun, sunPosition, universe } from '../src/world/handcrafted';
import type { Place } from '../src/world/types';
import { whereabouts } from '../src/world/whereabouts';

const places = handcrafted.places();
const named = (at: Position, before?: Place, among = places) => whereabouts(among, at, before).name;
/** A position this far from a place, along a direction. */
const off = (place: { position: Position }, metres: number, way: Vec3 = [0.6, 0.8, 0]) => move(place.position, scale(normalize(way), metres));
const homeward = normalize(displacement(boötesVoid.position, milkyWay.position));
const inVoid = (radii: number) => off(boötesVoid, radii * boötesVoid.radius, homeward);

describe('the place the label names', () => {
  it('is the void inside it, and the Milky Way outside', () => {
    expect(named(boötesVoid.position)).toBe('The Boötes Void');
    expect(named(inVoid(0.999))).toBe('The Boötes Void');
    expect(named(inVoid(1.001))).toBe('The Milky Way');
  });

  it('does not flip at the edge of the void', () => {
    let before = whereabouts(places, inVoid(0.99));
    for (let i = 0; i < 100; i++) {
      before = whereabouts(places, inVoid(1 + 0.02 * Math.sin(i)), before);
      expect(before).toBe(boötesVoid);
    }
    expect(named(inVoid(1.06), before)).toBe('The Milky Way');
    // Coming back, it must be inside again.
    expect(named(inVoid(1.01), milkyWay)).toBe('The Milky Way');
    expect(named(inVoid(0.99), milkyWay)).toBe('The Boötes Void');
  });

  it('is the Milky Way from 1.5, 10 and 1000 radii, and between its stars', () => {
    for (const radii of [1.5, 10, 1000]) expect(named(off(milkyWay, radii * milkyWay.radius, [0, -1, 0]))).toBe('The Milky Way');
    expect(named(move(sunPosition, [5000 * LIGHT_YEAR, 0, 0]))).toBe('The Milky Way');
    expect(named({ frame: milkyWayFrame, offset: add(sunPosition.offset, [0, 5000, 0]) })).toBe('The Milky Way');
  });

  it('is what is solid and near', () => {
    expect(named(startFlight(viewFromShot(shots.earth), earth).position)).toBe('Earth');
    expect(named(off(sun, 0.05 * AU))).toBe('The Sun');
    expect(named(off(sagittariusA, LIGHT_YEAR))).toBe('Sagittarius A*');
    expect(named(startFlight(viewFromShot(shots.speck), sagittariusA).position)).toBe('Sagittarius A*');
    // Within reach and a little beyond.
    expect(named(off(sagittariusA, 3.1 * LIGHT_YEAR), sagittariusA)).toBe('Sagittarius A*');
    expect(named(off(sagittariusA, 3.1 * LIGHT_YEAR))).toBe('The Milky Way');
  });

  it('is a visited galaxy beside it, and nothing forgotten', () => {
    const galaxy: Place = {
      name: 'Galaxy X', origin: 'imagined', position: { frame: universe, offset: [8, 3, 0] }, radius: 0.015 * MEGAPARSEC, closest: 0,
      arrival: { distance: 2.6, elevation: 0.6 }, galaxy: milkyWay.galaxy,
    };
    const among = [...places, galaxy];
    const beside = whereabouts(among, off(galaxy, galaxy.radius), undefined);
    expect(beside).toBe(galaxy);
    expect(whereabouts(among, off(galaxy, 1.25 * galaxy.radius), beside)).toBe(galaxy);
    // Left behind, it stays the nearest galaxy until the Milky Way is nearer.
    expect(whereabouts(among, off(galaxy, 20 * galaxy.radius), beside)).toBe(galaxy);
    expect(whereabouts(among, off(milkyWay, 2 * milkyWay.radius), beside)).toBe(milkyWay);
    expect(named(off(galaxy, galaxy.radius), beside)).toBe('The Milky Way'); // forgotten
  });

  it('is a visited star beside it', () => {
    const star: Place = {
      name: 'Star X', origin: 'imagined', position: { frame: milkyWayFrame, offset: add(sunPosition.offset, [40, 0, 0]) }, radius: 7e8, closest: 1.3,
      arrival: { distance: 6, elevation: 0.1 }, body: { kind: 'star', colour: [1, 1, 1], seed: 1 },
    };
    const among = [...places, star];
    expect(named(off(star, 10 * star.radius), milkyWay, among)).toBe('Star X');
    expect(length(displacement(star.position, sun.position)) / LIGHT_YEAR).toBeCloseTo(40, 6);
    expect(named(off(star, 4 * LIGHT_YEAR), star, among)).toBe('The Milky Way');
  });
});
