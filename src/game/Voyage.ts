import type { Moment, Visited } from '../render/Layer';
import { flightView, startFlight, stepFlight, turnView, type Axes, type Flight, type FlightInput } from '../flight/flight';
import { canWarpNear, leavingUp, nearPath, type NearPath } from '../flight/nearWarp';
import { NEAR_AFTER, nearWarpAt, type WarpLook } from '../flight/warpJump';
import { angleBetween, arrivalAt, OUT, planTrip, SETTLED, stepFlyTo, swingView, takeOver, trueMotion, type Trip } from '../flight/flyTo';
import type { View } from '../render/view';
import { LightTravel, obstacle } from '../home/light';
import { LIGHT, TOP_EXPONENT } from '../home/numbers';
import { displacement, move, rebase } from '../space/frames';
import { cross, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { sidesOf } from '../world/directions';
import { handcrafted } from '../world/handcrafted';
import { nearest, room } from '../world/nearest';
import { shareAt } from '../world/clock';
import { smooth } from '../space/smooth';
import { ORBITS_MOVE, orbitTo } from '../world/orbiting';
import type { Space } from '../world/space';
import type { Found } from '../world/cells';
import type { Home } from '../world/home';
import { isPlace, type Destination, type Place } from '../world/types';
import { Carry } from './carry';
import { ImaginedNebulae } from './ImaginedNebulae';
import { LoneHoles } from './LoneHoles';
import { lookedAt, type Sight } from './lookedAt';
import { Pace } from './Pace';
import type { Spot } from './spot';
import { Visits } from './Visits';

/**
 * A view the player turned swings back for the arrival: within this many stopping distances of the goal. From there
 * the ship needs about 8 s to settle, and half a turn takes about 6 s.
 */
const ARRIVING = 30;
/** Seconds without looking before it swings back. */
const WAIT = 1.5;
/** Seconds between looks for something to visit. */
const LOOK_EVERY = 1 / 8;
/** A speed under this share of the room around the ship, in a second, counts as standing still. */
const CRAWL = 1e-3;
/**
 * By a flight's goal, within so many arrival distances, the keys start this share as strong and are whole after so
 * many seconds held. The pace goes by the room there, and a short press would else carry the ship most of the way in.
 */
const NEARBY = 3, GENTLE_START = 0.1, GENTLE = 3.5;

/** A warp within a system that is going on. */
interface NearWarp { readonly goal: Place; readonly path: NearPath; seconds: number; arrived: boolean; done(): void }

/** Radians: a view this near its goal is lined up with it for a warp. */
const LINED_UP = 0.02;

/** An imagined object with no name yet: a galaxy as the cells hold it, or the cell of a lone hole. */
/** itself: the galaxy is meant, not its black hole. */
export type Imagined = { readonly galaxy: Found; readonly itself?: boolean } | { readonly home: Home; readonly cell: readonly [number, number, number] }
  | { readonly nebula: readonly [number, number, number] }
  /** A star of the Milky Way. */
  | { readonly star: Found };

/** The game apart from its drawing: where the camera is, where it is going, and what is there. */
export class Voyage {
  flight: Flight;
  /** The automatic flight under way, if any. */
  trip?: Trip;
  /** Set while the view turns to the goal of a warp jump. */
  private aim?: { readonly goal: Destination; turning: number; done(lined: boolean): void };
  /** Set from the start of a warp within a system until its picture has settled. */
  private warp?: NearWarp;
  /** Set while the ship flies at the speed of light. */
  private light?: LightTravel;
  /** The power of ten times light speed that was last chosen: light speed goes at it, and it is kept for next time. */
  lightExponent = 0;
  /** The movement asked for at the last step: light speed is ended only by a new press, not by one held since before. */
  private moved: Vec3 = [0, 0, 0];
  /** What light speed last came to rest before, or could not start for. Read and cleared by whoever tells of it. */
  stoppedShort?: Place;
  /**
   * During a trip, the automatic flight as if nobody looked around. It alone decides the path and speed.
   * flight is what the player sees: the same, or this with a view of their own.
   */
  private ship?: Flight;
  /** Set while the player's view differs from the ship's: seconds since they turned it, and how fast it swings back. */
  private looked?: { idle: number; turning: number };
  private readonly visits: Visits;
  private readonly pace: Pace;
  private readonly lone: LoneHoles;
  private readonly clouds = new ImaginedNebulae();
  /** Seconds since the last look for something to visit. */
  private unlooked = 0;
  private readonly real = handcrafted.places();
  /** The clock that everything moves by: seconds of the game at full pace, and the share of that pace it runs at. */
  private time = 0;
  private share = 1;
  private readonly carry = new Carry();
  /** The goal of the last automatic flight, while the keys are still gentle there, and seconds they were held since. */
  private gentle?: { readonly goal: Place; held: number };

  /** time: of the clock, to start at. */
  constructor(readonly space: Space, opening: View, beside: Place, time = 0) {
    this.visits = new Visits(this, space, this.real);
    this.lone = new LoneHoles(space);
    this.pace = new Pace(this, space, this.real, this.visits, this.lone, this.clouds);
    space.visited.length = 0;
    // Another game may have left them elsewhere.
    this.setTime(time);
    this.flight = startFlight(opening, beside);
    this.takeUp(beside);
    this.pace.room = this.pace.measureRoom();
  }

  get visited(): readonly Visited[] { return this.visits.list; }
  get places(): readonly Place[] {
    const visits = this.visits.list;
    const places = visits.length ? [...this.real, ...visits.flatMap((visit) => [visit.place, ...visit.within])] : this.real;
    const near = [this.lone.place, this.clouds.place].filter((one) => !!one);
    return near.length ? [...places, ...near] : places;
  }
  /** Those for the list of places, which keeps some secrets. */
  get listedPlaces(): readonly Place[] {
    return this.places.filter(({ position, listedWithin }) => listedWithin === undefined
      || length(displacement(position, this.flight.position)) < listedWithin);
  }
  /** A lone black hole to hint at. */
  get unseen(): Place | undefined { return this.lone.hinted; }
  get near(): Place { return nearest(this.places, this.flight.position); }
  get clock(): { time: number; share: number } { return { time: this.time, share: this.share }; }

  /** How many times faster than really time runs at a place now. undefined where nothing moves. */
  faster(place: Place): number | undefined {
    return ORBITS_MOVE && place.faster && !this.light ? place.faster * this.share : undefined;
  }

  /** Puts the world at a time of the clock. The camera stays where it is. */
  setTime(time: number): void {
    this.time = time;
    for (const { orbit } of this.places) if (orbit) orbitTo(orbit, time);
  }

  private fitClock(): void { this.share = shareAt(this.places, this.flight.position); }

  /**
   * Metres per second, and 0 once that is a crawl beside what is near. stop() makes the last speed of a flight into a
   * throttle, which fades by a share at a time: after a landing by a galaxy it would take many seconds to fall under what
   * the label counts as still, and show meanwhile as billions of times light speed.
   */
  get speed(): number {
    const speed = length(this.flight.velocity);
    if (this.light) return speed;
    const around = this.trip ? room(this.near, this.flight.position) : this.pace.room;
    return speed < CRAWL * around ? 0 : speed;
  }

  /**
   * Moves on by one frame. Movement takes back control from an automatic flight, and a new press of it from light speed.
   * Turning only looks around.
   */
  step(input: FlightInput, seconds: number): void {
    const pressed = input.move.some((value, axis) => value !== 0 && Math.sign(value) !== Math.sign(this.moved[axis]));
    this.moved = input.move;
    if ((this.trip && input.move.some(Boolean)) || (this.light && pressed)) this.stop();
    if (input.move.some(Boolean)) this.cancelLineUp();
    // At light speed the planets' clock stands: in real time they would barely move, and the camera goes with none.
    // In a warp within a system too, so that the goal stays where it was aimed at.
    if (!this.light && (!this.warp || this.warp.arrived)) this.moveWorld(seconds);
    if (this.warp) this.warpOn(seconds);
    else if (this.light) this.shine(seconds);
    else if (this.trip) this.fly(input.turn, seconds);
    else if (this.aim) this.turnToAim(seconds);
    else {
      this.pace.updateRoom(seconds, !input.move.some(Boolean));
      this.flight = stepFlight(this.flight, this.gently(input, seconds), seconds, this.near, this.pace.room);
    }
    this.space.update(this.flight.position, seconds);
    const goal = this.trip?.goal ?? this.warp?.goal;
    this.lone.look(this.flight.position, this.speed, goal);
    this.clouds.look(this.flight.position, goal);
    this.unlooked += seconds;
    if (!this.trip && !this.warp && this.unlooked >= LOOK_EVERY) {
      this.unlooked = 0;
      this.visits.reach();
    }
    this.visits.handOver(seconds);
  }

  get atLightSpeed(): boolean { return !!this.light; }

  get liningUp(): boolean { return !!this.aim; }

  /**
   * Stops where it is and turns the view to the goal, for a warp jump there. True once it faces it. False if anything
   * else was asked of the ship first: movement, a stop, a flight, a jump or light speed.
   */
  lineUp(goal: Destination): Promise<boolean> {
    this.endWarp();
    this.cancelLineUp();
    if (this.trip || this.light) this.stop();
    this.gentle = undefined;
    this.flight = { ...this.flight, velocity: [0, 0, 0], drive: [0, 0, 0], turning: 0 };
    return new Promise((done) => { this.aim = { goal, turning: 0, done }; });
  }

  cancelLineUp(): void { this.endLineUp(false); }

  private endLineUp(lined: boolean): void {
    const aim = this.aim;
    this.aim = undefined;
    aim?.done(lined);
  }

  /** One frame of lining up. */
  private turnToAim(seconds: number): void {
    const aim = this.aim!, { flight } = this;
    const offset = displacement(flight.position, aim.goal.position);
    const forward = length(offset) > 0 ? normalize(offset) : flight.forward;
    // Up stays as near to what it was as facing the goal allows. For a warp within the system, which shows the sky all
    // along, it rolls towards the arrival's up already here, at the gentle rate of this turn.
    const { goal } = aim;
    const wanted = isPlace(goal) && canWarpNear(flight, goal) ? leavingUp(flight, goal) : flight.up;
    const lean = sub(wanted, scale(forward, dot(wanted, forward)));
    const up = length(lean) > 1e-6 ? normalize(lean) : sidesOf(forward)[0];
    const to = { forward, up, right: cross(forward, up) };
    const swing = swingView(flight, to, aim.turning, seconds);
    aim.turning = swing.turning;
    this.flight = { ...flight, right: swing.view.right, up: swing.view.up, forward: swing.view.forward };
    // Not to the last hair, which takes seconds: the jump cuts away from here.
    if (swing.aligned || angleBetween(this.flight, to) < LINED_UP) this.endLineUp(true);
  }

  /** A warp within a system is going on, which the game treats as a jump. */
  get warping(): boolean { return !!this.warp; }
  /** The one that is going on, by its own clock, for the sound. */
  get nearWarp(): NearWarp | undefined { return this.warp; }
  /** What its picture is made of now. */
  get warpLook(): WarpLook | undefined { return this.warp && nearWarpAt(this.warp.seconds, this.warp.path.lasts); }

  /**
   * Flies there at once and for real, if the goal is a solid thing in this system: resolves when it is over.
   * Nothing if not, which is for the warp by tunnel.
   */
  warpNear(destination: Destination): Promise<void> | undefined {
    // Before it is made a place, which for a far object of a catalogue would be for nothing.
    if (length(displacement(this.flight.position, destination.position)) > OUT) return undefined;
    const goal = this.visits.recall(destination);
    if (!canWarpNear(this.flight, goal)) return undefined;
    this.endWarp();
    this.cancelLineUp();
    if (this.trip || this.light) this.stop();
    this.gentle = this.looked = undefined;
    this.flight = { ...this.flight, velocity: [0, 0, 0], drive: [0, 0, 0], turning: 0 };
    const path = nearPath(this.flight, goal, this.places);
    return new Promise((done) => { this.warp = { goal, path, seconds: 0, arrived: false, done }; });
  }

  /** One frame of it. */
  private warpOn(seconds: number): void {
    const warp = this.warp!;
    try {
      warp.seconds += seconds;
      if (!warp.arrived) {
        this.flight = warp.path.at(warp.seconds);
        if (warp.seconds >= warp.path.lasts) {
          warp.arrived = true;
          this.visits.arriveAt(warp.goal);
          this.takeUp(warp.goal);
        }
      }
      if (warp.seconds >= warp.path.lasts + NEAR_AFTER) this.endWarp();
    } catch (error) {
      this.endWarp(); // whatever went wrong, the controls come back
      throw error;
    }
  }

  /** Ends it, wherever it is. */
  private endWarp(): void {
    const warp = this.warp;
    if (!warp) return;
    this.warp = undefined;
    if (!warp.arrived) this.takeUp();
    warp.done();
  }

  /** Chooses ten times more of light speed, or ten times less. */
  stepLight(by: number): void { this.lightExponent = Math.min(TOP_EXPONENT, Math.max(0, this.lightExponent + by)); }

  /**
   * Sets off at the speed of light, and on to the chosen multiple of it, the way the camera looks, ending any flight. False if something solid is right there,
   * which stoppedShort then names.
   */
  startLight(): boolean {
    this.endWarp();
    this.cancelLineUp();
    if (this.trip) this.stop();
    const { metres, place } = obstacle(this.flight.position, normalize(this.flight.forward), this.places);
    if (metres < 1000) {
      this.stoppedShort = place;
      return false;
    }
    this.gentle = this.stoppedShort = undefined;
    this.light = new LightTravel(this.flight.position, this.flight.forward);
    this.flight = { ...this.flight, velocity: scale(this.light.direction, LIGHT), drive: [0, 0, 0], turning: 0 };
    return true;
  }

  /** One frame at light speed. */
  private shine(seconds: number): void {
    const { position, velocity, stopped } = this.light!.step(this.flight.position, seconds, this.places, this.lightExponent);
    this.flight = { ...this.flight, position, velocity };
    if (!stopped) return;
    this.stoppedShort = stopped;
    this.stop();
  }

  /** The input with its movement weakened, while the ship is by a goal it has just flown to. */
  private gently(input: FlightInput, seconds: number): FlightInput {
    if (!this.gentle) return input;
    const { goal } = this.gentle;
    if (input.move.some(Boolean)) this.gentle.held += seconds;
    const { held } = this.gentle;
    if (held >= GENTLE || length(displacement(goal.position, this.flight.position)) > NEARBY * goal.arrival.distance * goal.radius) {
      this.gentle = undefined;
      return input;
    }
    const share = GENTLE_START + (1 - GENTLE_START) * smooth(0, GENTLE, held);
    // On the movement, not the pace, so that boost is weakened too. Two keys at once count as one, as in stepFlight.
    return { ...input, move: scale(input.move, share / Math.max(1, length(input.move))) };
  }

  /** Moves the clock and the places on, and the camera with the one it is by. */
  private moveWorld(seconds: number): void {
    this.fitClock();
    this.time += seconds * this.share;
    const moved = this.carry.step(this.places, this.flight.position, this.trip?.goal, seconds, this.time);
    if (!moved.some(Boolean)) return;
    const along = (flight: Flight): Flight => ({ ...flight, position: rebase(move(flight.position, moved)) });
    this.flight = along(this.flight);
    if (this.ship) this.ship = along(this.ship);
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
  flyTo(destination: Destination): void {
    this.endWarp();
    this.cancelLineUp();
    if (this.light) this.stop();
    // A view of the player's own turns to the new goal gently, not at the old flight's rate of turning.
    if (this.looked) this.flight = { ...this.flight, turning: 0 };
    this.flight = trueMotion(this.flight);
    this.looked = this.gentle = undefined;
    const goal = this.visits.recall(destination);
    // Leaving the galaxy the camera is in looks back at it.
    const { place } = this.space.home;
    this.trip = planTrip(this.flight, goal, this.near, place.galaxy ? place : undefined, this.places);
    this.ship = this.flight;
  }

  /** Puts the camera where an automatic flight to the goal would end, at rest. The cells there are not made yet: see settle. */
  jumpTo(destination: Destination): void {
    this.endWarp();
    this.cancelLineUp();
    this.trip = this.ship = this.looked = this.light = undefined;
    const goal = this.visits.recall(destination);
    this.visits.arriveAt(goal);
    if (goal.imaginedNebula) this.clouds.keep(goal);
    this.flight = arrivalAt(goal, this.flight);
    this.takeUp(goal);
  }

  /**
   * Stands at a view of a destination, measured in its radii, for the tools. Returns the place it became.
   * hole: beside the black hole of that galaxy instead.
   */
  standBeside(destination: Destination, view: (place: Place) => View, hole = false): Place {
    this.endWarp();
    let goal = this.visits.recall(destination);
    if (hole) {
      const its = this.visits.ofPlace(goal)?.hole;
      if (!its) throw new Error(`${goal.name} has no black hole that is drawn`);
      goal = its;
    }
    this.light = undefined;
    this.flight = startFlight(view(goal), goal);
    this.visits.arriveAt(goal);
    if (goal.imaginedNebula) this.clouds.keep(goal);
    this.takeUp(goal);
    return goal;
  }

  /** As standBeside, for an imagined object that has no name yet: a galaxy's black hole, a lone hole, a nebula or a star. */
  standBesideImagined(one: Imagined, view: (place: Place) => View): Place {
    if ('nebula' in one) return this.standBeside(this.clouds.recall(one.nebula)!, view);
    if ('star' in one) return this.standBeside(this.visits.visit(one.star, 'star'), view);
    return 'galaxy' in one
      ? this.standBeside(this.visits.visit(one.galaxy, 'galaxy'), view, !one.itself)
      : this.standBeside(this.lone.recall(one.home, one.cell)!, view);
  }

  /**
   * Once the camera has been put somewhere, the planets' hold on it and the clock suit the spot at once. along: the
   * place to go with if it moves, rather than whatever is near. The pace is to be measured there.
   */
  private takeUp(along?: Place, held?: Place): void {
    this.gentle = undefined;
    this.pace.stale = true;
    this.carry.snap(this.places, this.flight.position, along, held);
    this.fitClock();
  }

  /** After a move: fills the cells around the camera, and sets the pace to suit what is there. */
  async settle(): Promise<void> {
    let here = true; // still where it was asked for
    try { here = await this.space.settle(this.flight.position); } finally { if (here) this.pace.room = this.pace.measureRoom(); }
  }

  /** Where the player is, to come back to. */
  get spot(): Spot {
    const near = this.near;
    const { position, forward, up, fov } = this.flight;
    const offset = displacement(near.position, position), held = this.carry.holding?.name;
    return { near: near.name, offset, forward, up, fov, time: this.time, held, ...this.madeFrom(near) };
  }

  /** What a place is made from, to make it again. Nothing for one that is always there. */
  madeFrom(place: Place): Pick<Spot, 'imagined' | 'real' | 'galaxy' | 'home' | 'lone' | 'nebula'> {
    return place.unseen ? { lone: place.unseen.cell, ...this.visits.savedHome(place.unseen.key) }
      : place.imaginedNebula ? { nebula: place.imaginedNebula } : this.visits.saved(place);
  }

  /** The place that a saved spot is beside, made again if need be. undefined if it is not here. */
  placeOf(spot: Spot): Place | undefined {
    const place = this.lookUp(spot)?.() ?? this.real.find((one) => one.name === spot.near);
    return place?.name === spot.near ? place : undefined;
  }

  /** As Visits.lookUp, for lone holes and nebulae too. */
  private lookUp(spot: Spot): (() => Place | undefined) | undefined {
    const { lone, nebula } = spot;
    const home = lone && this.visits.lookUpHome(spot);
    return nebula ? () => this.clouds.recall(nebula)
      : lone ? home && (() => this.lone.recall(home(), lone)) : this.visits.lookUp(spot);
  }

  /** Comes back to a saved spot, at rest. False if it makes no sense here, and then nothing has changed. */
  restore(spot: Spot): boolean {
    const { near, offset, forward, up, fov, time, held } = spot;
    const before = this.time;
    let place = this.real.find((one) => one.name === near);
    const again = this.lookUp(spot);
    if (!again) return false;
    // The world first: the position is measured from where the place was then.
    this.setTime(time);
    place = again() ?? place;
    const position = place && rebase(move(place.position, offset));
    // A little inside the limit is rounding: the camera is held exactly on it.
    const outside = (one: Place) => length(displacement(one.position, position!)) >= one.radius * one.closest * 0.999999;
    if (!position || place!.name !== near || !this.places.every(outside)) {
      this.visits.clear();
      this.lone.clear();
      this.clouds.clear();
      this.setTime(before);
      return false;
    }
    this.endWarp();
    this.visits.arriveAt(place!);
    const right = normalize(cross(forward, up));
    this.trip = this.ship = this.looked = this.light = undefined;
    this.flight = { position, velocity: [0, 0, 0], drive: [0, 0, 0], forward, right, up: cross(right, forward), fov, turning: 0 };
    this.takeUp(undefined, this.places.find((one) => one.name === held));
    return true;
  }

  /** Ends an automatic flight or light speed, wherever it is. The view stays as it is. */
  stop(): void {
    this.endWarp();
    this.cancelLineUp();
    if (this.light) {
      this.light = undefined;
      this.flight = { ...this.flight, velocity: [0, 0, 0], drive: [0, 0, 0] };
      this.takeUp();
      return;
    }
    const stopping = !!this.trip;
    if (this.trip && !this.trip.goal.empty) this.gentle = { goal: this.trip.goal, held: 0 };
    this.trip = this.ship = this.looked = undefined;
    this.flight = trueMotion(this.flight);
    this.pace.room = this.pace.measureRoom(stopping);
    this.flight = takeOver(this.flight, this.pace.room);
  }

  /**
   * What the camera looks at: the place closest to the middle of the view, real or imagined. A star or galaxy among the
   * sprites becomes a place of its own, so that it can be flown to.
   */
  lookedAt(): Place | undefined { return lookedAt(this.flight, this.places, this.space, this.visits)?.place(); }

  /** What is within reach, in radians, of a direction from the camera. Changes nothing until its place() is asked for. */
  pointedAt(direction: Vec3, reach: number): Sight | undefined {
    return lookedAt({ position: this.flight.position, forward: direction }, this.places, this.space, this.visits, reach);
  }

  moment(seconds: number, step: number, snap = false): Moment {
    return { pose: this.flight, places: this.places, visited: this.visits.list, space: this.space, seconds, clock: this.time, step, snap };
  }

  /** Distance from a place, in its radii. */
  distance(place: Place): number { return length(flightView(this.flight, place).position); }
}
