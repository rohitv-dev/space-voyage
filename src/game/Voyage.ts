import type { Moment } from '../render/Layer';
import { flightView, startFlight, stepFlight, type Flight, type FlightInput } from '../flight/flight';
import { planTrip, stepFlyTo, takeOver, type Trip } from '../flight/flyTo';
import type { View } from '../render/view';
import { displacement, removeFrame, type Frame, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { dot, length } from '../space/vec3';
import type { Found } from '../world/cells';
import { galaxyPlace, starPlace } from '../world/imagined';
import { handcrafted, milkyWay, milkyWayFrame, universe } from '../world/handcrafted';
import { nearest, room } from '../world/nearest';
import type { Space } from '../world/space';
import type { Place } from '../world/types';

/** Megaparsecs per second at most, so that the emptiest places stay under control. */
const LIMIT = 60;
/** Free flight slows for imagined galaxies too, but only when this near, in units of the distance to them. */
const GALAXY_ROOM = 4;

/** The game apart from its drawing: where the camera is, where it is going, and what is there. */
export class Voyage {
  flight: Flight;
  /** The automatic flight under way, if any. */
  trip?: Trip;
  /** The imagined place being visited, with frames of its own. */
  private visiting?: { place: Place; frame: Frame };
  private readonly real = handcrafted.places();

  constructor(readonly space: Space, opening: View, beside: Place) {
    this.flight = startFlight(opening, beside);
  }

  get places(): readonly Place[] { return this.visiting ? [...this.real, this.visiting.place] : this.real; }
  get near(): Place { return nearest(this.places, this.flight.position); }

  /** Metres of room around the camera, which set the pace of free flight. */
  get room(): number {
    const around = Math.min(room(this.near, this.flight.position), LIMIT * MEGAPARSEC);
    const galaxy = this.space.galaxies.find(this.space.galaxiesAt, true, (_x, _y, _z, distance, data, start) => Math.max(distance, data[start + 4]));
    return galaxy ? Math.min(around, Math.max(galaxy.distance, galaxy.values[4]) * MEGAPARSEC * GALAXY_ROOM) : around;
  }

  /** Moves on by one frame. Any steering takes back control from an automatic flight. */
  step(input: FlightInput, seconds: number): void {
    const steering = input.move.some(Boolean) || input.turn.some(Boolean);
    if (this.trip && steering) this.stop();
    if (this.trip) {
      const { flight, arrived } = stepFlyTo(this.flight, seconds, this.trip);
      this.flight = flight;
      if (arrived) this.stop();
    } else this.flight = stepFlight(this.flight, input, seconds, this.near, this.room);
    this.space.update(this.flight.position, seconds);
    this.forget();
  }

  /** Starts an automatic flight. */
  flyTo(goal: Place): void { this.trip = planTrip(this.flight, goal, this.near, milkyWay); }

  /** Ends an automatic flight, wherever it is. */
  stop(): void {
    this.trip = undefined;
    this.flight = takeOver(this.flight, this.room);
  }

  /**
   * What the camera looks at: the place closest to the middle of the view, real or imagined. An imagined star or galaxy
   * becomes a place of its own, so that it can be flown to.
   */
  lookedAt(): Place | undefined {
    const { position, forward } = this.flight;
    let best: Place | undefined, least = 0.12; // radians from the middle of the view
    for (const place of this.places) {
      const way = displacement(position, place.position), distance = length(way);
      if (distance < place.radius * Math.max(1, place.closest)) continue;
      // Anything large counts from its edge.
      const angle = Math.max(0, Math.acos(Math.min(1, Math.max(-1, dot(way, forward) / distance))) - place.radius / distance);
      if (angle < least) { least = angle; best = place; }
    }
    if (best) return best;
    // Bright and central wins.
    const score = (x: number, y: number, z: number, distance: number, data: Float32Array, start: number) => {
      const cosine = (x * forward[0] + y * forward[1] + z * forward[2]) / distance;
      if (cosine < 0.995) return Infinity;
      return Math.acos(Math.min(1, cosine)) + 0.004 * Math.log(1 + (distance * distance) / data[start + 3]);
    };
    const galaxy = this.space.galaxies.find(this.space.galaxiesAt, false, score), star = this.space.stars.find(this.space.starsAt, false, score);
    const value = (found?: Found) => (found ? score(...found.offset, found.distance, found.values, 0) : Infinity);
    if (!galaxy && !star) return undefined;
    return value(star) <= value(galaxy) ? this.visit(star!, 'star') : this.visit(galaxy!, 'galaxy');
  }

  /** Gives an imagined star or galaxy a frame of its own. */
  private visit(found: Found, kind: 'star' | 'galaxy'): Place {
    if (this.visiting && !this.trip) this.drop();
    const parent = kind === 'star' ? milkyWayFrame : universe;
    const size = (kind === 'star' ? this.space.stars : this.space.galaxies).sizes[found.cell.level];
    const { x, y, z } = found.cell, v = found.values;
    const at: Position = { frame: parent, offset: [(x + v[0]) * size, (y + v[1]) * size, (z + v[2]) * size] };
    const place = kind === 'star' ? starPlace(at, found) : galaxyPlace(at, found);
    let frame = place.position.frame;
    while (frame.parent !== parent) frame = frame.parent!;
    this.visiting = { place, frame };
    return place;
  }

  /** Forgets a visited place once it is far behind. */
  private forget(): void {
    if (!this.visiting || this.trip?.goal === this.visiting.place) return;
    const { place } = this.visiting;
    if (length(displacement(place.position, this.flight.position)) > (place.galaxy ? 60 * place.radius : 5 * LIGHT_YEAR)) this.drop();
  }

  private drop(): void {
    const { frame } = this.visiting!;
    for (let f: Frame | null = this.flight.position.frame; f; f = f.parent) if (f === frame) return; // still inside
    removeFrame(frame);
    this.visiting = undefined;
  }

  moment(seconds: number, step: number, snap = false): Moment {
    return { pose: this.flight, places: this.places, space: this.space, seconds, step, snap };
  }

  /** Distance from a place, in its radii. */
  distance(place: Place): number { return length(flightView(this.flight, place).position); }
}
