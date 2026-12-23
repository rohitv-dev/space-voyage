import type { Moment } from '../render/Layer';
import { flightView, startFlight, stepFlight, turnView, type Axes, type Flight, type FlightInput } from '../flight/flight';
import { angleBetween, planTrip, SETTLED, stepFlyTo, swingView, takeOver, type Trip } from '../flight/flyTo';
import type { View } from '../render/view';
import { displacement, removeFrame, type Frame, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { dot, length, normalize, type Vec3 } from '../space/vec3';
import type { Found } from '../world/cells';
import { smooth } from '../world/galaxyShape';
import { galaxyPlace, starPlace } from '../world/imagined';
import { handcrafted, milkyWay, milkyWayFrame, universe } from '../world/handcrafted';
import { nearest, room } from '../world/nearest';
import type { Space } from '../world/space';
import type { Place } from '../world/types';

/** Megaparsecs per second at most, so that the emptiest places stay under control. */
const LIMIT = 60;
/**
 * Imagined galaxies slow free flight too, by leaving room for it, in units of their distance: little for one that the
 * camera is heading at, much for those passing at the side. So the player can stop at any, and the rest streak past.
 */
const AHEAD = 2.5, ASIDE = 30;
/** Cosines of the angles from the way of flight at which a galaxy counts as aside, and as ahead. */
const CONE = [0.985, 0.9985] as const;
/** Seconds for the pace to follow, when it falls and when it rises. */
const PACE_FALLS = 0.12, PACE_RISES = 0.8;
/**
 * A view the player turned swings back for the arrival: within this many stopping distances of the goal. From there
 * the ship needs about 8 s to settle, and half a turn takes about 6 s.
 */
const ARRIVING = 30;
/** Seconds without looking before it swings back. */
const WAIT = 1.5;

/** The game apart from its drawing: where the camera is, where it is going, and what is there. */
export class Voyage {
  flight: Flight;
  /** The automatic flight under way, if any. */
  trip?: Trip;
  /**
   * During a trip, the automatic flight as if nobody looked around. It alone decides the path and speed.
   * flight is what the player sees: the same, or this with a view of their own.
   */
  private ship?: Flight;
  /** Set while the player's view differs from the ship's: seconds since they turned it, and how fast it swings back. */
  private looked?: { idle: number; turning: number };
  /** Metres of room that set the pace of free flight. */
  private room: number;
  /** The imagined place being visited, with frames of its own. */
  private visiting?: { place: Place; frame: Frame };
  private readonly real = handcrafted.places();

  constructor(readonly space: Space, opening: View, beside: Place) {
    this.flight = startFlight(opening, beside);
    this.room = this.measureRoom();
  }

  get places(): readonly Place[] { return this.visiting ? [...this.real, this.visiting.place] : this.real; }
  get near(): Place { return nearest(this.places, this.flight.position); }

  /**
   * Metres of room around the camera, which set the pace of free flight. stopping: an automatic flight is ending, so go
   * by the way it was moving: the player may be looking elsewhere.
   */
  private measureRoom(stopping = false): number {
    const { position, velocity, drive, forward } = this.flight;
    const around = Math.min(room(this.near, position), LIMIT * MEGAPARSEC);
    const moving = stopping ? length(velocity) > 0 : length(drive) > 0.05;
    const [a, b, c] = moving ? normalize(velocity) : forward;
    const score = (x: number, y: number, z: number, distance: number, data: Float32Array, start: number) => {
      const ahead = smooth(...CONE, (x * a + y * b + z * c) / distance);
      return Math.max(distance, data[start + 4]) * Math.exp(Math.log(ASIDE) + Math.log(AHEAD / ASIDE) * ahead);
    };
    const galaxy = this.space.galaxies.find(this.space.galaxiesAt, true, score);
    return galaxy ? Math.min(around, score(...galaxy.offset, galaxy.distance, galaxy.values, 0) * MEGAPARSEC) : around;
  }

  /** The room, following with a short delay, so that passing galaxies cause no jerks. Real places count at once. */
  private updateRoom(seconds: number): void {
    const now = this.measureRoom(), change = Math.log(now / this.room);
    const eased = this.room * Math.exp(change * (1 - Math.exp(-seconds / (change < 0 ? PACE_FALLS : PACE_RISES))));
    this.room = Math.min(eased, room(this.near, this.flight.position));
  }

  /** Moves on by one frame. Movement takes back control from an automatic flight. Turning only looks around. */
  step(input: FlightInput, seconds: number): void {
    if (this.trip && input.move.some(Boolean)) this.stop();
    if (this.trip) this.fly(input.turn, seconds);
    else {
      this.updateRoom(seconds);
      this.flight = stepFlight(this.flight, input, seconds, this.near, this.room);
    }
    this.space.update(this.flight.position, seconds);
    this.forget();
  }

  /** One frame of an automatic flight. */
  private fly(turn: Vec3, seconds: number): void {
    const trip = this.trip!, looking = turn.some(Boolean);
    const { flight: ship, arrived } = stepFlyTo(this.ship!, seconds, trip);
    this.ship = ship;
    let view: Axes = this.flight; // where the player left it
    if (looking) {
      view = turnView(view, turn);
      this.looked = { idle: 0, turning: 0 };
    } else if (this.looked) {
      this.looked.idle += seconds;
      const left = length(displacement(ship.position, trip.goal.position));
      if (this.looked.idle >= WAIT && left < ARRIVING * trip.goal.arrival.distance * trip.goal.radius) {
        const swing = swingView(view, ship, this.looked.turning, seconds);
        view = swing.view;
        this.looked.turning = swing.turning;
        if (swing.aligned) this.looked = undefined;
      }
    }
    this.flight = this.looked ? { ...ship, right: view.right, up: view.up, forward: view.forward } : ship;
    // At the end, wait for the view to come nearly round, and leave it just there. A view being turned stays the player's.
    if (arrived && (!this.looked || looking || angleBetween(this.flight, ship) < SETTLED)) this.stop();
  }

  /** Starts an automatic flight from what the player sees. */
  flyTo(goal: Place): void {
    // A view of the player's own turns to the new goal gently, not at the old flight's rate of turning.
    if (this.looked) this.flight = { ...this.flight, turning: 0 };
    this.looked = undefined;
    this.trip = planTrip(this.flight, goal, this.near, milkyWay);
    this.ship = this.flight;
  }

  /** Ends an automatic flight, wherever it is. The view stays as it is. */
  stop(): void {
    const stopping = !!this.trip;
    this.trip = this.ship = this.looked = undefined;
    this.room = this.measureRoom(stopping);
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
