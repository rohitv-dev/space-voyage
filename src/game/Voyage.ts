import type { Moment, Visited } from '../render/Layer';
import { flightView, startFlight, stepFlight, turnView, type Axes, type Flight, type FlightInput } from '../flight/flight';
import { angleBetween, arrivalAt, planTrip, SETTLED, stepFlyTo, swingView, takeOver, trueMotion, type Trip } from '../flight/flyTo';
import type { View } from '../render/view';
import { displacement, move, rebase, removeFrame, type Frame, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { add, cross, dot, length, normalize, type Vec3 } from '../space/vec3';
import { sameObject, type Found, type Identity, type Score } from '../world/cells';
import { smooth, VOLUME_FROM, type GalaxyShape } from '../world/galaxyShape';
import { galaxyPlace, starPlace } from '../world/imagined';
import { handcrafted, milkyWay, milkyWayFrame, universe } from '../world/handcrafted';
import { homeOf, milkyWayHome, WORLD_SEED, type Home } from '../world/home';
import { nearest, room } from '../world/nearest';
import { shareAt } from '../world/clock';
import { ORBITS_MOVE, orbitTo, PLANET_SEEN } from '../world/orbiting';
import { imaginedPlanets } from '../world/planets';
import { mixSeed } from '../world/random';
import type { Space } from '../world/space';
import { isPlace, type Destination, type Place } from '../world/types';
import { Carry } from './carry';
import type { Spot } from './spot';

/** Megaparsecs per second at most, so that the emptiest places stay under control. */
const LIMIT = 60;
/**
 * Imagined galaxies slow free flight too, by leaving room for it, in units of their distance. The nearest, whichever
 * way it lies, sets the cruising pace, at ASIDE. One in the way brakes harder, down to AHEAD. So the player can stop
 * at any, and the rest streak past.
 */
const AHEAD = 2.5, ASIDE = 30;
/** No galaxy this far away, in megaparsecs, can leave less room than this. A hair under, against rounding. */
const leastRoom = (distance: number) => distance * Math.min(AHEAD, ASIDE) * (1 - 1e-6);
/** Seconds for the cruising pace to follow, both ways. Slow, or it would swing as galaxies come and go beside the way. */
const CRUISE = 3;
/**
 * A galaxy is in the way if the line of flight misses its middle by little: so many of its radii, and such a share of
 * its distance, for aim that is not exact. Wholly in the way within the first of each pair, not at all beyond the second.
 */
const MISS_RADII = [1, 2] as const, MISS_SHARE = [0.002, 0.006] as const;
/**
 * Cosines of the angles from the way of flight at which a galaxy counts as aside, and as ahead, for a player who has
 * let go: more generous, so that the ship still stops before one it only roughly heads at.
 */
const CONE = [0.985, 0.9985] as const;
/** Seconds for the pace to follow, when it falls and when it rises. */
const PACE_FALLS = 0.12, PACE_RISES = 0.8;
/**
 * The fastest, as a difference of logarithms per second, that the pace falls while no movement key is held. Galaxies
 * roughly ahead count at once when the keys are let go, and the ship would jolt.
 */
const PACE_BRAKES = 6;
/** The most, as a difference of logarithms, that the pace counts as behind when it rises: recovering is then no jerk. */
const MOST_BEHIND = 3;
/**
 * A view the player turned swings back for the arrival: within this many stopping distances of the goal. From there
 * the ship needs about 8 s to settle, and half a turn takes about 6 s.
 */
const ARRIVING = 30;
/** Seconds without looking before it swings back. */
const WAIT = 1.5;
/** Visited places kept at once. The sprites can leave out no more. */
const MOST_VISITED = 4;
/** Seconds for an exact body or volume to take over from its sprite, or to give back. */
const HAND_OVER = 0.5;
/**
 * The most that taking over or giving back changes the logarithm of the pace of flight in a second: 1.22 times a frame
 * at 60. A star far from any named place leaves many thousand times less room than the open, too much to take over as
 * fast as the drawing. A visit starts at least SLOW seconds of flight away, so that braking at this rate covers at most
 * 1 / (SLOW * PACE_STEEPEST), a sixth, of the way there.
 */
const PACE_STEEPEST = 12;
/** Radians: a place from the sprites that looks smaller is picked by looking as the sprite it came from, not as a named place. */
const SMALL = 0.01;
/**
 * In lookedAt, a star this near the middle, in radians, and this bright, as its distance in light-years squared over its
 * luminosity (about magnitude 4.5), wins over a named place further off the middle, or over an empty region.
 */
const CENTRAL = 0.02, PLAIN = 0.13;
/** A star is visited by itself within this share of how far it is seen, where its sprite is still exact to a small part of a pixel. */
const STAR_NEAR = 0.02;
/** And forgotten no nearer than this share, so that its sprite is exact again when it comes back. */
const STAR_FAR = 0.05;
/**
 * A galaxy is visited by itself within this many radii: safely before it looks large enough for its volume, taken for
 * a field of 50 degrees on 1800 lines. On finer screens the volume only fades in a little later.
 */
const GALAXY_NEAR = 1800 / (VOLUME_FROM[0] * 2 * Math.tan((25 * Math.PI) / 180));
/** Only what would take longer than this to reach is visited by itself: what rushes past is left alone. Seconds. */
const SLOW = 0.5;
/** Seconds between looks for something to visit. */
const LOOK_EVERY = 1 / 8;

class Visit implements Visited {
  /** 0..1, how far the hand-over has gone. */
  progress = 0;
  /** An imagined star's planets and their moons. */
  planets: readonly Place[] = [];
  /** 0..1, how far it has taken over the pace of flight: share, or behind it where that would be too sudden. */
  paced = 0;
  /** Set when it has to make room for another. */
  evicted = false;
  constructor(readonly place: Place, readonly frame: Frame, readonly found: Found, readonly kind: 'star' | 'galaxy', readonly forgetBeyond: number) {}
  get share(): number { return smooth(0, 1, this.progress); }
  /** A galaxy's: what its stars are made from. */
  home?: Home;
  /** An imagined star's: the visit of its galaxy, unless that is one that is always there. A companion's: its neighbour's. */
  host?: Visit;
}

/** A visit and every one it needs: a star's galaxy, and a companion's larger neighbour. */
function chain(visit?: Visit): Visit[] {
  const all: Visit[] = [];
  for (let one = visit; one; one = one.host) all.push(one);
  return all;
}

/** Where an imagined star lives. */
interface Host { readonly home: Home; readonly host?: Visit }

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
  /** Metres of room that the galaxies about leave, whichever way the ship flies, following slowly. */
  private cruise = 0;
  /**
   * Seconds since the pace was measured afresh, counted from when the galaxies' cells have come. What was measured
   * before that may be far off, so the cruising pace follows the faster the younger it is.
   */
  private age = 0;
  /** Set when the camera has been put somewhere, until the pace is measured there. */
  private stale = false;
  /** The places from the sprites being visited, with frames of their own, oldest first. */
  private readonly visits: Visit[] = [];
  /** What forgotten places were made from, to make them again if one is still asked for, from a list opened earlier. */
  private readonly forgotten = new WeakMap<Place, Visit>();
  /** Seconds since the last look for something to visit. */
  private unlooked = 0;
  private readonly real = handcrafted.places();
  /** The clock that everything moves by: seconds of the game at full pace, and the share of that pace it runs at. */
  private time = 0;
  private share = 1;
  private readonly carry = new Carry();

  /** time: of the clock, to start at. */
  constructor(readonly space: Space, opening: View, beside: Place, time = 0) {
    space.visited.length = 0;
    // Another game may have left them elsewhere.
    this.setTime(time);
    this.flight = startFlight(opening, beside);
    this.takeUp(beside);
    this.room = this.measureRoom();
  }

  get visited(): readonly Visited[] { return this.visits; }
  get places(): readonly Place[] {
    return this.visits.length ? [...this.real, ...this.visits.flatMap((visit) => [visit.place, ...visit.planets])] : this.real;
  }
  get near(): Place { return nearest(this.places, this.flight.position); }
  get clock(): { time: number; share: number } { return { time: this.time, share: this.share }; }

  /** How many times faster than really time runs at a place now. undefined where nothing moves. */
  faster(place: Place): number | undefined {
    return ORBITS_MOVE && place.faster ? place.faster * this.share : undefined;
  }

  /** Puts the world at a time of the clock. The camera stays where it is. */
  setTime(time: number): void {
    this.time = time;
    for (const { orbit } of this.places) if (orbit) orbitTo(orbit, time);
  }

  private fitClock(): void { this.share = shareAt(this.places, this.flight.position); }

  /**
   * Metres of room around the camera, which set the pace of free flight, all at once. stopping: an automatic flight is
   * ending, so go by the way it was moving: the player may be looking elsewhere.
   */
  private measureRoom(stopping = false): number {
    this.cruise = this.openRoom();
    this.age = 0;
    this.stale = false;
    return this.slowed(this.inTheWay(Math.min(this.realRoom(), this.cruise), true, stopping));
  }

  private realRoom(): number {
    return room(nearest(this.real, this.flight.position), this.flight.position);
  }

  /** The room that the nearest imagined galaxy leaves, whichever way it lies. Real places are left out: they do not lag. */
  private openRoom(): number {
    const score: Score = (_x, _y, _z, distance, data, start) => Math.max(distance, data[start + 4]) * ASIDE;
    return this.leastByGalaxies(LIMIT * MEGAPARSEC, score, (distance) => distance * ASIDE * (1 - 1e-6));
  }

  /**
   * The least of pace and the room that the galaxies in the way leave. wide: the player is not steering at anything, so
   * count those roughly ahead too.
   */
  private inTheWay(pace: number, wide: boolean, stopping = false): number {
    const { velocity, drive, forward } = this.flight;
    const moving = stopping ? length(velocity) > 0 : length(drive) > 0.05;
    const [a, b, c] = moving ? normalize(velocity) : forward;
    const score: Score = (x, y, z, distance, data, start) => {
      const along = x * a + y * b + z * c, radius = data[start + 4];
      if (along <= 0) return Infinity;
      const miss = Math.sqrt(Math.max(0, distance * distance - along * along));
      const inner = MISS_RADII[0] * radius + MISS_SHARE[0] * distance, outer = MISS_RADII[1] * radius + MISS_SHARE[1] * distance;
      const ahead = Math.max(1 - smooth(inner, outer, miss), wide ? smooth(...CONE, along / distance) : 0);
      return ahead ? Math.max(distance, radius) * Math.exp(Math.log(ASIDE) + Math.log(AHEAD / ASIDE) * ahead) : Infinity;
    };
    return this.leastByGalaxies(pace, score, leastRoom);
  }

  /** The least of pace, in metres, and what any imagined galaxy scores, in megaparsecs. atLeast: see CellStream.find. */
  private leastByGalaxies(pace: number, score: Score, atLeast: (distance: number) => number): number {
    for (const { stream, at } of this.space.streamsOf('galaxy')) {
      // Only a galaxy that leaves less room matters. A hair over, so that rounding loses none.
      const galaxy = stream.find(at, true, score, atLeast, (pace / MEGAPARSEC) * (1 + 1e-6));
      if (galaxy) pace = Math.min(pace, score(...galaxy.offset, galaxy.distance, galaxy.values, 0) * MEGAPARSEC);
    }
    return pace;
  }

  /** The room with the visited places counted. Each counts by how far it has taken over, evenly in ratios. */
  private slowed(pace: number): number {
    return this.visits.reduce((least, { place, planets, paced }) => [place, ...planets].reduce((low, one) => {
      const own = room(one, this.flight.position);
      return own < pace ? Math.min(low, pace * (own / pace) ** paced) : low;
    }, least), pace);
  }

  /** The room, following with a short delay, so that passing galaxies cause no jerks. Real places count at once. */
  private updateRoom(seconds: number, wide: boolean): void {
    // A settle that the game overtook has measured nothing, and the pace is still that of the place left.
    if (this.stale) this.room = this.measureRoom();
    if (this.age || this.space.galaxies.filled) this.age += seconds;
    const follow = this.age ? 1 - Math.exp(-seconds / Math.min(CRUISE, this.age)) : 1;
    this.cruise *= (this.openRoom() / this.cruise) ** follow;
    const now = this.slowed(this.inTheWay(Math.min(this.realRoom(), this.cruise), wide));
    const change = Math.min(MOST_BEHIND, Math.log(now / this.room));
    const eased = change * (1 - Math.exp(-seconds / (change < 0 ? PACE_FALLS : PACE_RISES)));
    const limited = wide ? Math.max(-PACE_BRAKES * seconds, eased) : eased;
    this.room = Math.min(this.room * Math.exp(limited), this.slowed(this.realRoom()));
  }

  /** Moves on by one frame. Movement takes back control from an automatic flight. Turning only looks around. */
  step(input: FlightInput, seconds: number): void {
    if (this.trip && input.move.some(Boolean)) this.stop();
    this.moveWorld(seconds);
    if (this.trip) this.fly(input.turn, seconds);
    else {
      this.updateRoom(seconds, !input.move.some(Boolean));
      this.flight = stepFlight(this.flight, input, seconds, this.near, this.room);
    }
    this.space.update(this.flight.position, seconds);
    this.unlooked += seconds;
    if (!this.trip && this.unlooked >= LOOK_EVERY) {
      this.unlooked = 0;
      this.reach();
    }
    this.handOver(seconds);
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
    // A view of the player's own turns to the new goal gently, not at the old flight's rate of turning.
    if (this.looked) this.flight = { ...this.flight, turning: 0 };
    this.flight = trueMotion(this.flight);
    this.looked = undefined;
    const goal = this.recall(destination);
    // Leaving the galaxy the camera is in looks back at it.
    const { place } = this.space.home;
    this.trip = planTrip(this.flight, goal, this.near, place.galaxy ? place : undefined, this.places);
    this.ship = this.flight;
  }

  /** A place about to be gone to: makes it again if it was forgotten, and keeps it if it was leaving. */
  private recall(destination: Destination): Place {
    // An object of a catalogue that was only listed becomes a place now.
    let goal = isPlace(destination) ? destination
      : this.visit(this.space.realOf(destination.catalogue.kind)!.blocks.found(destination.catalogue.key)!, destination.catalogue.kind);
    const before = this.forgotten.get(goal);
    if (before) {
      const star = this.revisit(before), { name } = goal;
      goal = goal === before.place ? star : this.visitOf(star).planets.find((one) => one.name === name)!;
    }
    for (const one of chain(this.ofPlace(goal))) one.evicted = false;
    return goal;
  }

  /** Visits again what was forgotten. A star's galaxy comes back first. */
  private revisit({ found, kind, home, host }: Visit): Place {
    if (kind === 'galaxy' || !home) return this.visit(found, kind);
    if (!host) return this.visit(found, kind, { home });
    const galaxy = this.visitOf(this.revisit(host));
    return this.visit(found, kind, { home: galaxy.home!, host: galaxy });
  }

  private visitOf(place: Place): Visit { return this.visits.find((one) => one.place === place)!; }

  /** The visit a place belongs to, if any: as its star or galaxy, or as one of its planets. */
  private ofPlace(place: Place | undefined): Visit | undefined {
    return place && this.visits.find((one) => one.place === place || one.planets.includes(place));
  }

  /** Puts the camera where an automatic flight to the goal would end, at rest. The cells there are not made yet: see settle. */
  jumpTo(destination: Destination): void {
    this.trip = this.ship = this.looked = undefined;
    const goal = this.recall(destination);
    this.arriveAt(goal);
    this.flight = arrivalAt(goal, this.flight);
    this.takeUp(goal);
  }

  /** Stands at a view of a destination, measured in its radii, for the tools. Returns the place it became. */
  standBeside(destination: Destination, view: (place: Place) => View): Place {
    const goal = this.recall(destination);
    this.flight = startFlight(view(goal), goal);
    this.arriveAt(goal);
    this.takeUp(goal);
    return goal;
  }

  /** After a jump, only the goal is still visited, and shows exactly at once. */
  private arriveAt(goal: Place): void {
    const needed = chain(this.ofPlace(goal));
    for (let i = this.visits.length - 1; i >= 0; i--) {
      if (!needed.includes(this.visits[i])) this.remove(i);
      else this.visits[i].progress = this.visits[i].paced = 1;
    }
  }

  /**
   * Once the camera has been put somewhere, the planets' hold on it and the clock suit the spot at once. along: the
   * place to go with if it moves, rather than whatever is near. The pace is to be measured there.
   */
  private takeUp(along?: Place, held?: Place): void {
    this.stale = true;
    this.carry.snap(this.places, this.flight.position, along, held);
    this.fitClock();
  }

  /** After a move: fills the cells around the camera, and sets the pace to suit what is there. */
  async settle(): Promise<void> {
    let here = true; // still where it was asked for
    try { here = await this.space.settle(this.flight.position); } finally { if (here) this.room = this.measureRoom(); }
  }

  /** Where the player is, to come back to. */
  get spot(): Spot {
    const near = this.near, visit = this.ofPlace(near);
    const { position, forward, up, fov } = this.flight;
    const offset = displacement(near.position, position), held = this.carry.holding?.name;
    const spot: Spot = { near: near.name, offset, forward, up, fov, time: this.time, held };
    if (!visit) return spot;
    // Whose an imagined star is, unless it is the Milky Way's.
    const { host, home } = visit;
    const whose = visit.kind !== 'star' ? {} : host ? { galaxy: madeOf(host) } : home?.key ? { home: home.key } : {};
    return { ...spot, ...madeOf(visit), ...whose };
  }

  /** Comes back to a saved spot, at rest. False if it makes no sense here, and then nothing has changed. */
  restore({ near, offset, forward, up, fov, time, held, imagined, real, galaxy, home }: Spot): boolean {
    const before = this.time;
    let place = this.real.find((one) => one.name === near);
    // Everything is looked up before anything is visited.
    const own = (imagined || real) && this.foundAgain({ imagined, real }), from = galaxy && this.foundAgain(galaxy);
    const fixed = this.space.fixed.find((one) => one.key === home);
    if (((imagined || real) && !own) || (galaxy && !from) || (home !== undefined && !fixed)) return false;
    // The world first: the position is measured from where the place was then.
    this.setTime(time);
    if (own) {
      const galaxyVisit = from && this.visitOf(this.visit(from.found, from.kind));
      const host: Host | undefined = galaxyVisit ? { home: galaxyVisit.home!, host: galaxyVisit } : fixed && { home: fixed };
      // A star of another home than the Milky Way is told apart by whose it is.
      const id: Identity = host && own.found.id.from === 'cells' ? { ...own.found.id, of: host.home.key } : own.found.id;
      const visited = this.visit({ ...own.found, id }, own.kind, host);
      place = this.visitOf(visited).planets.find((one) => one.name === near) ?? visited;
    }
    const position = place && rebase(move(place.position, offset));
    // A little inside the limit is rounding: the camera is held exactly on it.
    const outside = (one: Place) => length(displacement(one.position, position!)) >= one.radius * one.closest * 0.999999;
    if (!position || place!.name !== near || !this.places.every(outside)) {
      for (let i = this.visits.length - 1; i >= 0; i--) this.remove(i);
      this.setTime(before);
      return false;
    }
    this.arriveAt(place!);
    const right = normalize(cross(forward, up));
    this.trip = this.ship = this.looked = undefined;
    this.flight = { position, velocity: [0, 0, 0], drive: [0, 0, 0], forward, right, up: cross(right, forward), fov, turning: 0 };
    this.takeUp(undefined, this.places.find((one) => one.name === held));
    return true;
  }

  /** What a saved spot's object was made from, as it is found. */
  private foundAgain({ imagined, real }: Pick<Spot, 'imagined' | 'real'>): { found: Found; kind: 'star' | 'galaxy' } | undefined {
    if (real) {
      const found = this.space.realOf(real.kind)?.blocks.found(real.key);
      return found && { found, kind: real.kind };
    }
    const { kind, cell: [level, x, y, z], index, values } = imagined!;
    const stream = kind === 'star' ? this.space.stars : this.space.galaxies;
    if (level >= stream.sizes.length || index >= stream.capacity) return undefined;
    const size = stream.sizes[level], at: Vec3 = [(x + values[0]) * size, (y + values[1]) * size, (z + values[2]) * size];
    const id = { from: 'cells' as const, level, x, y, z, index };
    return { found: { id, at, reach: size, values: Float32Array.from(values), offset: [0, 0, 0], distance: 0 }, kind };
  }

  /** Ends an automatic flight, wherever it is. The view stays as it is. */
  stop(): void {
    const stopping = !!this.trip;
    this.trip = this.ship = this.looked = undefined;
    this.flight = trueMotion(this.flight);
    this.room = this.measureRoom(stopping);
    this.flight = takeOver(this.flight, this.room);
  }

  /**
   * What the camera looks at: the place closest to the middle of the view, real or imagined. A star or galaxy among the
   * sprites becomes a place of its own, so that it can be flown to.
   */
  lookedAt(): Place | undefined {
    const { position, forward } = this.flight;
    let best: Place | undefined, least = 0.12; // radians from the middle of the view
    // The visited star nearest the middle of those too small to be picked here: it is picked further down.
    let small: Place | undefined, off = least;
    // From inside a galaxy its stars stand in front of every other one, however large that one looks.
    const own = this.space.home.place;
    const inside = !!own.galaxy && length(displacement(position, own.position)) < own.radius;
    for (const place of this.places) {
      const way = displacement(position, place.position), distance = length(way);
      // A planet or moon too far to be seen is not looked at.
      const world = place.orbit || place.moonlet || (place.body && place.body.kind !== 'star');
      if (distance < place.radius * Math.max(1, place.closest) || (world && distance > PLANET_SEEN)) continue;
      // Anything large counts from its edge.
      const angle = Math.max(0, Math.acos(Math.min(1, Math.max(-1, dot(way, forward) / distance))) - place.radius / distance);
      // One visited from its sprite is picked as that sprite would be: a small one, or a galaxy seen from inside one.
      if ((place.radius / distance < SMALL || (inside && place.galaxy)) && this.visits.some((visit) => visit.place === place)) {
        if (!place.galaxy && angle < off) { off = angle; small = place; }
        continue;
      }
      // Where a companion and its neighbour both cover the middle, the companion is meant.
      const inner = angle === least && !!place.galaxy?.host && this.ofPlace(place)?.host?.place === best;
      if (angle < least || inner) { least = angle; best = place; }
    }
    // A planet does not win over its own star, where that is nearer the middle.
    if (best && off < least && this.ofPlace(small)!.planets.includes(best)) return small;
    // Bright and central wins.
    const score = (x: number, y: number, z: number, distance: number, data: Float32Array, start: number) => {
      const cosine = (x * forward[0] + y * forward[1] + z * forward[2]) / distance;
      if (cosine < 0.995) return Infinity;
      return Math.acos(Math.min(1, cosine)) + 0.004 * Math.log(1 + (distance * distance) / data[start + 3]);
    };
    const value = (found?: Found) => (found ? score(...found.offset, found.distance, found.values, 0) : Infinity);
    const host = this.hosting();
    const bestOf = (kind: 'star' | 'galaxy') => this.space.streamsOf(kind)
      .map(({ stream, at }) => (stream === this.space.stars && !host ? undefined : stream.find(at, false, score)))
      .reduce((least, found) => (value(found) < value(least) ? found : least));
    const star = bestOf('star');
    if (best) {
      // What is looked at straight on wins: a plain star, over an empty region or a place further off the middle.
      if (!star || star.distance ** 2 / star.values[3] > PLAIN) return best;
      const angle = Math.acos(Math.min(1, dot(star.offset, forward) / star.distance));
      return angle < CENTRAL && (best.empty || angle < least) ? this.visit(star, 'star', host) : best;
    }
    const galaxy = bestOf('galaxy');
    if (!galaxy && !star) return undefined;
    // Inside another galaxy its stars come before every galaxy, which is most often the very one the camera is in.
    const first = inside && own !== milkyWay && !!star;
    return first || value(star) <= value(galaxy) ? this.visit(star!, 'star', host) : this.visit(galaxy!, 'galaxy');
  }

  /** Where an imagined star picked now would live. undefined while none can be seen. */
  private hosting(): Host | undefined {
    const { home, starsInReach, fixed } = this.space;
    if (!starsInReach) return undefined;
    const host = this.visits.find((one) => one.kind === 'galaxy' && one.home?.key === home.key);
    if (host) return { home: host.home!, host };
    return fixed.includes(home) ? { home } : undefined;
  }

  /** Visits by itself a star or galaxy that the camera has come slowly near. */
  private reach(): void {
    const speed = length(this.flight.velocity);
    // The nearest of each kind, imagined and real, so that none keeps another waiting.
    for (const { stream, at } of this.space.streamsOf('star')) {
      const host = this.hosting(); // again each time: a visit may have made room
      if (stream === this.space.stars && !host) continue;
      const star = stream.find(at, true, (_x, _y, _z, distance, _data, start) => {
        const share = distance / stream.reachAt(start);
        return share < STAR_NEAR ? share : Infinity;
      });
      if (star && star.distance * LIGHT_YEAR > speed * SLOW) this.visit(star, 'star', host);
    }
    for (const { stream, at } of this.space.streamsOf('galaxy')) {
      const galaxy = stream.find(at, true, (_x, _y, _z, distance, data, start) => {
        const radii = distance / data[start + 4];
        return radii < GALAXY_NEAR ? radii : Infinity;
      });
      if (galaxy && galaxy.distance * MEGAPARSEC > speed * SLOW) this.visit(galaxy, 'galaxy');
    }
  }

  /**
   * Gives a star or galaxy a frame of its own, or finds the one it has. host: where an imagined star lives, if not in the
   * Milky Way, where the real ones are too.
   */
  private visit(found: Found, kind: 'star' | 'galaxy', host?: Host): Place {
    const known = this.visits.find((one) => one.kind === kind && sameObject(one.found.id, found.id));
    if (known) {
      known.evicted = false;
      return known.place;
    }
    const real = found.id.from === 'catalogue' ? this.space.realOf(kind)!.place(found.id.key) : undefined;
    // A companion is drawn with its larger neighbour, which is therefore visited with it, and stays as long.
    const larger = real?.galaxy?.host;
    const neighbour = larger === undefined ? undefined
      : this.visitOf(this.visit(this.space.realOf(kind)!.blocks.found(larger)!, kind));
    this.makeRoom(neighbour ?? host?.host);
    const imagined = found.id.from === 'cells';
    const own = host?.home ?? milkyWayHome;
    const centre = kind === 'star' && imagined ? own.place.position : undefined;
    const parent = kind === 'galaxy' ? universe : (centre?.frame ?? milkyWayFrame);
    const at: Position = { frame: parent, offset: centre ? add(centre.offset, found.at) : found.at };
    const place = real ?? (kind === 'star' ? starPlace(at, found) : galaxyPlace(at, found));
    let frame = place.position.frame;
    while (frame.parent !== parent) frame = frame.parent!;
    const forgetBeyond = kind === 'galaxy' ? 60 * place.radius : Math.max(5, STAR_FAR * found.reach) * LIGHT_YEAR;
    const visit = new Visit(place, frame, found, kind, forgetBeyond);
    if (kind === 'galaxy') {
      this.space.visited.push(visit.home = homeOf(place as Place & { galaxy: GalaxyShape }, found.id));
      visit.host = neighbour;
    }
    else if (imagined) {
      visit.home = own;
      visit.host = host?.host;
      visit.planets = this.planetsOf(place, found);
    }
    this.visits.push(visit);
    return place;
  }

  /** An imagined star's planets, from its own lasting numbers, so always the same. Where they are by now. */
  private planetsOf(star: Place, { id, values }: Found): Place[] {
    if (id.from !== 'cells') return [];
    const seed = mixSeed(WORLD_SEED, id.level, id.x, id.y, id.z, id.index, ...[...(id.of ?? '')].map((letter) => letter.charCodeAt(0)));
    const planets = imaginedPlanets(seed, star.name, star.position, star.radius, values[4]);
    for (const { orbit } of planets) orbitTo(orbit!, this.time);
    return planets;
  }

  /**
   * Before another joins a full list. What does not show yet goes at once. Otherwise the furthest starts to leave, and
   * the new one waits its turn for the moment that takes. holding: the galaxy of the one joining, which must stay, with
   * all that it needs.
   */
  private makeRoom(holding?: Visit): void {
    const held = chain(holding);
    for (let i = this.visits.length - 1; i >= 0 && this.visits.length >= MOST_VISITED; i--) {
      const { progress, paced } = this.visits[i];
      if (!progress && !paced && !held.includes(this.visits[i]) && this.mayGo(this.visits[i])) this.remove(i);
    }
    this.keep(MOST_VISITED - 1, holding);
  }

  /** Sends the furthest away until no more than this many are staying. */
  private keep(most: number, holding?: Visit): void {
    const staying = this.visits.filter((one) => !one.evicted), held = chain(holding);
    if (staying.length <= most) return;
    const away = ({ place }: Visit) => length(displacement(place.position, this.flight.position));
    const furthest = staying.filter((one) => !held.includes(one) && this.mayGo(one)).sort((a, b) => away(b) - away(a));
    for (const one of furthest.slice(0, staying.length - most)) one.evicted = true;
  }

  /**
   * Not while it is the goal, or the camera is inside its frame. A galaxy also not while a visited star lives in it, or
   * while it is the home and its stars can be seen.
   */
  private mayGo(visit: Visit): boolean {
    const { frame, kind, home } = visit, { position } = this.flight;
    for (let f: Frame | null = position.frame; f; f = f.parent) if (f === frame) return false;
    if (kind === 'galaxy') {
      if (home!.key === this.space.home.key && home!.inReach(position)) return false;
      for (const one of this.visits) if (one.host === visit) return false;
    }
    return this.ofPlace(this.trip?.goal) !== visit;
  }

  private remove(index: number): void {
    const [gone] = this.visits.splice(index, 1);
    removeFrame(gone.frame);
    if (gone.kind === 'galaxy') this.space.visited.splice(this.space.visited.indexOf(gone.home!), 1);
    for (const place of [gone.place, ...gone.planets]) this.forgotten.set(place, gone);
  }

  /** Moves every share on, and forgets the places that are far behind once their sprites have them back. */
  private handOver(seconds: number): void {
    this.keep(MOST_VISITED); // one that was leaving may have been asked for again
    const open = Math.min(room(nearest(this.real, this.flight.position), this.flight.position), LIMIT * MEGAPARSEC);
    // Neither the goal nor what it needs is left behind, however far off they are still.
    const needed = chain(this.ofPlace(this.trip?.goal));
    for (let i = 0; i < this.visits.length; i++) {
      const visit = this.visits[i];
      const leaving = !needed.includes(visit)
        && (visit.evicted || length(displacement(visit.place.position, this.flight.position)) > visit.forgetBeyond);
      if (!leaving) {
        if (i < MOST_VISITED) visit.progress = Math.min(1, visit.progress + seconds / HAND_OVER);
      } else {
        visit.progress = Math.max(0, visit.progress - seconds / HAND_OVER);
      }
      // The pace follows, but no faster in ratios than PACE_STEEPEST. Where the place leaves no less room, at once.
      const folds = Math.max(1e-6, Math.log(open / room(visit.place, this.flight.position))), most = (PACE_STEEPEST * seconds) / folds;
      visit.paced += Math.max(-most, Math.min(most, visit.share - visit.paced));
      if (leaving && !visit.progress && !visit.paced && this.mayGo(visit)) this.remove(i--);
    }
  }

  moment(seconds: number, step: number, snap = false): Moment {
    return { pose: this.flight, places: this.places, visited: this.visits, space: this.space, seconds, clock: this.time, step, snap };
  }

  /** Distance from a place, in its radii. */
  distance(place: Place): number { return length(flightView(this.flight, place).position); }
}

/** What a visit was made from, as a saved spot keeps it. */
function madeOf({ kind, found: { id, values } }: Visit): Pick<Spot, 'imagined' | 'real'> {
  if (id.from === 'catalogue') return { real: { kind, key: id.key } };
  const { level, x, y, z, index } = id;
  return { imagined: { kind, cell: [level, x, y, z], index, values: [...values] } };
}
