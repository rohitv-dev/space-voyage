/** The stars and galaxies from the sprites that have places of their own for a while. */
import type { Visited } from '../render/Layer';
import type { Trip } from '../flight/flyTo';
import { displacement, removeFrame, type Frame, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { add, length, type Vec3 } from '../space/vec3';
import { sameObject, type Found, type Identity } from '../world/cells';
import { smooth } from '../space/smooth';
import { VOLUME_FROM, type GalaxyShape } from '../world/galaxyShape';
import { DRAWN, holeOf, holePlace } from '../world/holes';
import { galaxyPlace, starPlace } from '../world/imagined';
import { milkyWayFrame, universe } from '../world/handcrafted';
import { homeKey, homeOf, milkyWayHome, type Home } from '../world/home';
import { youngDisc, youngRoll } from '../world/imaginedDiscs';
import { companionOf, starSeed } from '../world/imaginedHoles';
import { pairedStars, pairRoll } from '../world/imaginedPairs';
import { nearest, room } from '../world/nearest';
import { orbitTo } from '../world/orbiting';
import { imaginedPlanets } from '../world/planets';
import type { Space } from '../world/space';
import { isPlace, type Destination, type Place } from '../world/types';
import { LIMIT } from './Pace';
import type { Spot } from './spot';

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

export class Visit implements Visited {
  /** 0..1, how far the hand-over has gone. */
  progress = 0;
  /** The places inside it: a star's planets and moons, a galaxy's black hole. */
  within: readonly Place[] = [];
  /** A galaxy's black hole, if it is one that is drawn, or the small one beside an imagined star. */
  hole?: Place;
  /** 0..1, how far it has taken over the pace of flight: share, or behind it where that would be too sudden. */
  paced = 0;
  /** Set when it has to make room for another. */
  evicted = false;
  constructor(readonly place: Place, readonly frame: Frame, readonly found: Found, readonly kind: 'star' | 'galaxy', readonly forgetBeyond: number) {}
  get share(): number { return smooth(0, 1, this.progress); }
  /** A galaxy's: what its own stars are made from. */
  stars?: Home;
  /** An imagined star's: whose star it is. */
  livesIn?: Home;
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

/** What visiting needs to know of the ship. */
export interface Ship {
  readonly flight: { readonly position: Position; readonly velocity: Vec3 };
  /** The automatic flight under way, if any. */
  readonly trip?: Pick<Trip, 'goal'>;
  readonly clock: { readonly time: number };
}

export class Visits {
  /** The places from the sprites being visited, with frames of their own, oldest first. */
  readonly list: Visit[] = [];
  /** What forgotten places were made from, to make them again if one is still asked for, from a list opened earlier. */
  private readonly forgotten = new WeakMap<Place, Visit>();

  /** real: the places that are always there. */
  constructor(private readonly ship: Ship, private readonly space: Space, private readonly real: readonly Place[]) {}

  /** A place about to be gone to: makes it again if it was forgotten, and keeps it if it was leaving. */
  recall(destination: Destination): Place {
    // An object of a catalogue that was only listed becomes a place now.
    let goal = isPlace(destination) ? destination
      : this.visit(this.space.realOf(destination.catalogue.kind)!.blocks.found(destination.catalogue.key)!, destination.catalogue.kind);
    const before = this.forgotten.get(goal);
    if (before) {
      const again = this.revisit(before), { name } = goal;
      goal = goal === before.place ? again : this.visitOf(again).within.find((one) => one.name === name)!;
    }
    for (const one of chain(this.ofPlace(goal))) one.evicted = false;
    return goal;
  }

  /** Visits again what was forgotten. A star's galaxy comes back first. */
  private revisit({ found, kind, livesIn, host }: Visit): Place {
    if (kind === 'galaxy' || !livesIn) return this.visit(found, kind);
    if (!host) return this.visit(found, kind, { home: livesIn });
    const galaxy = this.visitOf(this.revisit(host));
    return this.visit(found, kind, { home: galaxy.stars!, host: galaxy });
  }

  private visitOf(place: Place): Visit { return this.list.find((one) => one.place === place)!; }

  /** The visit a place belongs to, if any: as its star or galaxy, or as a place inside it. */
  ofPlace(place: Place | undefined): Visit | undefined {
    return place && this.list.find((one) => one.place === place || one.within.includes(place));
  }

  /** After a jump, only the goal is still visited, and shows exactly at once. */
  arriveAt(goal: Place): void {
    // A lone hole needs the galaxy it is in.
    const needed = chain(this.ofPlace(goal) ?? this.ofPlace(goal.unseen?.home));
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (!needed.includes(this.list[i])) this.remove(i);
      else this.list[i].progress = this.list[i].paced = 1;
    }
  }

  /** Forgets every one. */
  clear(): void {
    for (let i = this.list.length - 1; i >= 0; i--) this.remove(i);
  }

  /** What a saved spot keeps of the visit that the place belongs to. Nothing for a place that is always there. */
  saved(place: Place): Pick<Spot, 'imagined' | 'real' | 'galaxy' | 'home'> {
    const visit = this.ofPlace(place);
    if (!visit) return {};
    // Whose an imagined star is, unless it is the Milky Way's.
    const { host, livesIn } = visit;
    const whose = visit.kind !== 'star' ? {} : host ? { galaxy: madeOf(host) } : livesIn?.key ? { home: livesIn.key } : {};
    return { ...madeOf(visit), ...whose };
  }

  /** As saved(), for a lone hole: whose stars are around it. */
  savedHome(key: string): Pick<Spot, 'galaxy' | 'home'> {
    const galaxy = this.list.find((one) => one.stars?.key === key);
    return galaxy ? { galaxy: madeOf(galaxy) } : key ? { home: key } : {};
  }

  /** As lookUp(), for that: undefined if it is not here, or else what gets the home, visiting its galaxy if need be. */
  lookUpHome({ galaxy, home }: Spot): (() => Home) | undefined {
    const from = galaxy && this.foundAgain(galaxy);
    const fixed = this.space.fixed.find((one) => one.key === (home ?? ''));
    if (galaxy) return from && (() => this.visitOf(this.visit(from.found, from.kind)).stars!);
    return fixed && (() => fixed);
  }

  /**
   * Looks up what a saved spot was made from, visiting nothing: undefined if some of it is not here. Otherwise returns
   * what visits it again and finds the place named near, or nothing for a spot that was by no visit.
   */
  lookUp({ near, imagined, real, galaxy, home }: Spot): (() => Place | undefined) | undefined {
    // Everything is looked up before anything is visited.
    const own = (imagined || real) && this.foundAgain({ imagined, real }), from = galaxy && this.foundAgain(galaxy);
    const fixed = this.space.fixed.find((one) => one.key === home);
    if (((imagined || real) && !own) || (galaxy && !from) || (home !== undefined && !fixed)) return undefined;
    return () => {
      if (!own) return undefined;
      const galaxyVisit = from && this.visitOf(this.visit(from.found, from.kind));
      const host: Host | undefined = galaxyVisit ? { home: galaxyVisit.stars!, host: galaxyVisit } : fixed && { home: fixed };
      // A star of another home than the Milky Way is told apart by whose it is.
      const id: Identity = host && own.found.id.from === 'cells' ? { ...own.found.id, of: host.home.key } : own.found.id;
      const visited = this.visit({ ...own.found, id }, own.kind, host);
      return this.visitOf(visited).within.find((one) => one.name === near) ?? visited;
    };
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

  /** Where an imagined star picked now would live. undefined while none can be seen. */
  hosting(): Host | undefined {
    const { home, starsInReach, fixed } = this.space;
    if (!starsInReach) return undefined;
    const host = this.list.find((one) => one.kind === 'galaxy' && one.stars?.key === home.key);
    if (host) return { home: host.stars!, host };
    return fixed.includes(home) ? { home } : undefined;
  }

  /** Visits by itself a star or galaxy that the camera has come slowly near. */
  reach(): void {
    const speed = length(this.ship.flight.velocity);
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
  visit(found: Found, kind: 'star' | 'galaxy', host?: Host): Place {
    const known = this.list.find((one) => one.kind === kind && sameObject(one.found.id, found.id));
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
    let place = real ?? (kind === 'star' ? starPlace(at, found) : galaxyPlace(at, found));
    // Some imagined stars of a galaxy have a black hole beside them.
    const pair = found.id.from === 'cells' && kind === 'star' && own.place.galaxy ? companionOf(starSeed(found.id), place) : undefined;
    place = pair?.star ?? place;
    // A few are young, with a disc.
    const rolled = imagined && kind === 'star' ? youngRoll(own, found) : undefined;
    const young = rolled && found.id.from === 'cells' ? youngDisc(place, rolled, starSeed(found.id)) : undefined;
    place = young?.star ?? place;
    // A few are one of a close pair.
    const paired = imagined && kind === 'star' ? pairRoll(own, found) : undefined;
    const two = paired && found.id.from === 'cells' ? pairedStars(place, paired, starSeed(found.id)) : undefined;
    place = two?.star ?? place;
    let frame = place.position.frame;
    while (frame.parent !== parent) frame = frame.parent!;
    const forgetBeyond = kind === 'galaxy' ? 60 * place.radius : Math.max(5, STAR_FAR * found.reach) * LIGHT_YEAR;
    const visit = new Visit(place, frame, found, kind, forgetBeyond);
    if (kind === 'galaxy') {
      const galaxy = place as Place & { galaxy: GalaxyShape }, hole = holeOf(homeKey(found.id), galaxy);
      const drawn = hole && DRAWN.includes(hole.kind) ? hole : undefined;
      this.space.visited.push(visit.stars = homeOf(galaxy, found.id, drawn && true));
      if (drawn) visit.within = [visit.hole = holePlace(galaxy, drawn)];
      visit.host = neighbour;
    }
    else if (imagined) {
      visit.livesIn = own;
      visit.host = host?.host;
      // A hole takes the place of its planets, so that none is in its way; so do a young star's disc and a partner.
      visit.within = pair ? [visit.hole = pair.hole] : young?.within ?? two?.within ?? this.planetsOf(place, found);
      for (const { orbit } of two?.within ?? []) if (orbit) orbitTo(orbit, this.ship.clock.time);
      if (pair) orbitTo(pair.hole.orbit!, this.ship.clock.time);
    }
    this.list.push(visit);
    return place;
  }

  /** An imagined star's planets, from its own lasting numbers, so always the same. Where they are by now. */
  private planetsOf(star: Place, { id, values }: Found): Place[] {
    if (id.from !== 'cells') return [];
    const planets = imaginedPlanets(starSeed(id), star.name, star.position, star.radius, values[4]);
    for (const { orbit } of planets) orbitTo(orbit!, this.ship.clock.time);
    return planets;
  }

  /**
   * Before another joins a full list. What does not show yet goes at once. Otherwise the furthest starts to leave, and
   * the new one waits its turn for the moment that takes. holding: the galaxy of the one joining, which must stay, with
   * all that it needs.
   */
  private makeRoom(holding?: Visit): void {
    const held = chain(holding);
    for (let i = this.list.length - 1; i >= 0 && this.list.length >= MOST_VISITED; i--) {
      const { progress, paced } = this.list[i];
      if (!progress && !paced && !held.includes(this.list[i]) && this.mayGo(this.list[i])) this.remove(i);
    }
    this.keep(MOST_VISITED - 1, holding);
  }

  /** Sends the furthest away until no more than this many are staying. */
  private keep(most: number, holding?: Visit): void {
    const staying = this.list.filter((one) => !one.evicted), held = chain(holding);
    if (staying.length <= most) return;
    const away = ({ place }: Visit) => length(displacement(place.position, this.ship.flight.position));
    const furthest = staying.filter((one) => !held.includes(one) && this.mayGo(one)).sort((a, b) => away(b) - away(a));
    for (const one of furthest.slice(0, staying.length - most)) one.evicted = true;
  }

  /**
   * Not while it is the goal, or the camera is inside its frame. A galaxy also not while a visited star lives in it, or
   * while it is the home and its stars can be seen.
   */
  private mayGo(visit: Visit): boolean {
    const { frame, kind, stars } = visit, { position } = this.ship.flight;
    for (let f: Frame | null = position.frame; f; f = f.parent) if (f === frame) return false;
    if (kind === 'galaxy') {
      if (stars!.key === this.space.home.key && stars!.inReach(position)) return false;
      for (const one of this.list) if (one.host === visit) return false;
    }
    return this.ofPlace(this.ship.trip?.goal) !== visit;
  }

  private remove(index: number): void {
    const [gone] = this.list.splice(index, 1);
    removeFrame(gone.frame);
    if (gone.kind === 'galaxy') this.space.visited.splice(this.space.visited.indexOf(gone.stars!), 1);
    for (const place of [gone.place, ...gone.within]) this.forgotten.set(place, gone);
  }

  /** Moves every share on, and forgets the places that are far behind once their sprites have them back. */
  handOver(seconds: number): void {
    this.keep(MOST_VISITED); // one that was leaving may have been asked for again
    const open = Math.min(room(nearest(this.real, this.ship.flight.position), this.ship.flight.position), LIMIT * MEGAPARSEC);
    // Neither the goal nor what it needs is left behind, however far off they are still.
    const needed = chain(this.ofPlace(this.ship.trip?.goal));
    for (let i = 0; i < this.list.length; i++) {
      const visit = this.list[i];
      const leaving = !needed.includes(visit)
        && (visit.evicted || length(displacement(visit.place.position, this.ship.flight.position)) > visit.forgetBeyond);
      if (!leaving) {
        if (i < MOST_VISITED) visit.progress = Math.min(1, visit.progress + seconds / HAND_OVER);
      } else {
        visit.progress = Math.max(0, visit.progress - seconds / HAND_OVER);
      }
      // The pace follows, but no faster in ratios than PACE_STEEPEST. Where the place leaves no less room, at once.
      const folds = Math.max(1e-6, Math.log(open / room(visit.place, this.ship.flight.position))), most = (PACE_STEEPEST * seconds) / folds;
      visit.paced += Math.max(-most, Math.min(most, visit.share - visit.paced));
      if (leaving && !visit.progress && !visit.paced && this.mayGo(visit)) this.remove(i--);
    }
  }
}

/** What a visit was made from, as a saved spot keeps it. */
function madeOf({ kind, found: { id, values } }: Visit): Pick<Spot, 'imagined' | 'real'> {
  if (id.from === 'catalogue') return { real: { kind, key: id.key } };
  const { level, x, y, z, index } = id;
  return { imagined: { kind, cell: [level, x, y, z], index, values: [...values] } };
}
