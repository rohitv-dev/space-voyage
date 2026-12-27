import type { Position } from '../space/frames';
import type { Vec3 } from '../space/vec3';
import type { Cluster } from './cluster';
import type { GalaxyShape } from './galaxyShape';
import type { Nebula } from './nebula';
import type { NeutronStar } from './neutronStars';
import type { Jet } from './quasar';
import type { Orbiting } from './orbiting';
import type { StarLook } from './starLook';
import type { Wind } from './wind';
import type { TrailShape } from './runaway';

/** Where an object comes from. "imagined" objects are always labelled as such to the player. */
export type Origin = 'catalogue' | 'handcrafted' | 'imagined';

/** Look and physics of one black hole. Lengths are in horizon radii. */
export interface BlackHole {
  readonly solarMasses: number;
  readonly discInner: number;
  readonly discOuter: number;
  /** Half-thickness divided by radius. */
  readonly discThickness: number;
  /** Artistic scale: 0 is deep red, 1 is blue-white. */
  readonly temperature: number;
  readonly brightness: number;
  /** 4 is physically true. Lower softens the difference between the two sides. */
  readonly dopplerStrength: number;
  /** How many times faster than reality the gas moves. */
  readonly timeScale: number;
  /** No disc: nothing is falling into it. */
  readonly bare?: true;
  /** A visited galaxy's disc, chosen in holes.ts, or a small disc's faint point. The other holes placed by hand have none. */
  readonly galaxyLook?: GalaxyLook;
}

export interface GalaxyLook {
  /** The disc's light is turned towards this colour at the same brightness, by this share, 0..1. */
  readonly tint: Vec3;
  readonly wash: number;
  /** How bright it is as a point, 0..1. */
  readonly glare: number;
  /** Colours the glare, which is blue-white by itself. */
  readonly glareTint: Vec3;
}

/** What a rocky world of another star is like. Every number is 0..1. */
export interface Surface {
  /** The colour of the ground by itself. */
  readonly ground: Vec3;
  /** The colour of its star's light. */
  readonly starlight: Vec3;
  /** Molten rock: from a few glowing cracks to seas of lava. */
  readonly heat: number;
  /** Frozen: from the poles, or from the night side if it faces its star. 1: all over. */
  readonly ice: number;
  /** Open water round the point under the star, of a world that faces it. */
  readonly sea: number;
  readonly dunes: number;
  /** Thin air, seen as haze at the edge. */
  readonly haze: number;
  readonly craters: number;
  /** Pale plains of old lava. */
  readonly pale: number;
  /** Long cracks in the ice. */
  readonly cracks: number;
  readonly roughness: number;
}

/** One great storm in the clouds of a gas planet. */
export interface Storm {
  /** Of its middle, in degrees. Latitude from the equator, north above 0. */
  readonly latitude: number;
  /**
   * Degrees eastwards (right-handed about the pole) from the body's own x axis, which is sidesOf(pole)[0] at time 0 of
   * the clock and turns with the body. No real longitude system.
   */
  readonly longitude: number;
  /** Half its width from east to west and from north to south, in radii of the body. */
  readonly size: readonly [number, number];
  readonly colour: Vec3;
  /** Real seconds for one turn of its inside, anticlockwise seen from outside with north up, and negative the other way. */
  readonly turn: number;
}

/** The disc of gas that a neutron star's companion feeds, drawn as a small hole's (BlackHoleLayer). */
export interface Fed {
  /** Lengths in horizon radii of the neutron star's mass. */
  readonly disc: BlackHole;
  /** The disc's own axes, y its pole, after so many real seconds of play. */
  readonly axes: (seconds: number) => readonly [Vec3, Vec3, Vec3];
}

/** Look of one star, planet or moon. */
export interface Body {
  /** 'world': a rocky world of another star, which surface describes. */
  readonly kind: 'star' | 'earth' | 'rock' | 'gas' | 'world' | 'io';
  /** For Io: the longitude in its own axes, in radians eastwards, that faces its planet. */
  readonly meridian?: number;
  readonly surface?: Surface;
  /** Main colour, 0..1. For a star, the colour of its light. */
  readonly colour: Vec3;
  /**
   * A star shown so much dimmer than the usual white disc, in its own colour made deeper, with soft large granules: so that
   * one seen large keeps its colour.
   */
  readonly face?: number;
  /** A star with granules, spots, prominences and a corona, drawn by sun.wgsl.ts from far enough in. */
  readonly look?: StarLook;
  readonly seed: number;
  /**
   * A star drawn smooth: a white dwarf, or one drawn out by its partner. shine: the light of its surface in those of a usual star. heated: added
   * on the face towards sun. stretch: how much longer it is along the way to sun, as a share. tip: instead, drawn out to a
   * point this many radii towards sun, as a star that loses gas there.
   */
  readonly dwarf?: {
    readonly shine: number; readonly heated?: number; readonly stretch?: number; readonly tip?: number;
    /** The colour of the heated face, blue-white if missing, and how strong bands of latitude are (a planet's). */
    readonly hot?: Vec3; readonly bands?: number;
    /**
     * With a tip: it touches its partner there. The distance between their middles in radii of this one, negative for one
     * of the two, so that both make the same surface where they meet.
     */
    readonly joined?: number;
  };
  /** Rings, from inner to outer edge, in radii. */
  readonly rings?: readonly [number, number];
  /** Saturn's rings, drawn by a layer of their own (world/saturnRings.ts): a ball only takes their shadow. */
  readonly ownRings?: true;
  readonly storm?: Storm;
  /** The star that lights it. */
  readonly sun?: Position;
  /** Real seconds for one turn against the stars, negative when backwards seen from its axis. See clock.ts. */
  readonly day?: number;
  /** It shows that star the same face always. */
  readonly locked?: true;
  /** A star's light from afar: brightness at one light-year, and how far it is seen in light-years (see Found.reach). */
  readonly glow?: { readonly luminosity: number; readonly reach: number };
}

export interface Place {
  readonly name: string;
  /** Other names it can be found by. */
  readonly aliases?: readonly string[];
  readonly origin: Origin;
  readonly position: Position;
  /** Metres. Flight near a place is measured in these. */
  readonly radius: number;
  /** The camera is gently held outside this distance, in radii. 0 for things you can fly through. */
  readonly closest: number;
  /**
   * Where an automatic flight ends. distance: in radii. elevation: radians above the place's equator. above: always on
   * the side of its axis, whichever side the camera comes from. way: the unit vector from the place to where the flight
   * ends, when the side matters too. aim: what to look at there, in metres from the place.
   */
  readonly arrival: { readonly distance: number; readonly elevation: number; readonly above?: true; readonly way?: Vec3; readonly aim?: Vec3 };
  /** Its north pole. Straight up if missing. */
  readonly axis?: Vec3;
  /** One short sentence for the label. */
  readonly about?: string;
  // What it is. At most one of these.
  readonly blackHole?: BlackHole;
  /** Two stars that circle the position, which is all this place itself is (closePair.ts). */
  readonly pair?: readonly [Place, Place];
  /** The star that circles a small black hole (smallHoles.ts) or feeds a neutron star (herculesX1.ts). */
  readonly companion?: Place;
  /** A galaxy or cluster placed by hand: the drawn hole at its centre, offered as a button (game/heart.ts). */
  readonly heart?: Place;
  /** Hipparcos number of a star that this place stands in for, which the catalogue then leaves out. */
  readonly hip?: number;
  /** The same by its Henry Draper number, for a star that has no Hipparcos number. */
  readonly hd?: number;
  /** A black hole's jet, if it has one and is not a place of its own making (3C 273's is quasarJet). */
  readonly jet?: Jet;
  readonly neutronStar?: NeutronStar;
  /** The disc of a neutron star that its companion feeds. */
  readonly fed?: Fed;
  /** The cloud that a young pulsar's wind blows round it. */
  readonly wind?: Wind;
  /** A cloud of gas and dust with its middle at the position (nebula.ts). radius is its size. */
  readonly nebula?: Nebula;
  /** An imagined nebula: the cell that it is made from (imaginedNebulae.ts). */
  readonly imaginedNebula?: readonly [number, number, number];
  readonly body?: Body;
  /** How it moves, if it does while the game runs. */
  readonly orbit?: Orbiting;
  /** How many times faster than really its system runs at the clock's full pace. */
  readonly faster?: number;
  readonly galaxy?: GalaxyShape;
  /** A thin line of young stars, with its centre halfway along. */
  readonly trail?: TrailShape;
  /** A ball of stars, with its middle at the position. radius: within which half its light appears. */
  readonly cluster?: Cluster;
  /** A black hole that is only a candidate: what offers it says so. */
  readonly doubted?: true;
  /** A hole inside a cloud: its disc alone is drawn over the cloud, its shadow black. The light behind is not bent. */
  readonly shrouded?: true;
  /** An empty region. It never sets the pace of flight. */
  readonly empty?: true;
  /**
   * A tiny moon beside its planet, drawn by a layer of its own: the star that lights it, and how near, in metres, it
   * sets the pace of flight and names the surroundings as solid things do. Further off, its planet does.
   */
  readonly moonlet?: { readonly sun: Position; readonly within: number };
  /**
   * A galaxy's black hole, or a star of a close pair: within this many metres it sets the pace of flight and is the one
   * near, as a moonlet is within moonlet.within; further off the galaxy or pair is.
   */
  readonly speaksWithin?: number;
  /** Metres within which it can be picked, if not speaksWithin. */
  readonly picksWithin?: number;
  /** Metres within which `about` is told, so that a secret is kept from afar. */
  readonly aboutWithin?: number;
  /** Metres within which the list of places has it. 0 for never. */
  readonly listedWithin?: number;
  /** A lone black hole (imaginedHoles.ts), which only speaks from close by. */
  readonly unseen?: Unseen;
  /** What it is in a catalogue, if it comes from one. */
  readonly catalogue?: CatalogueKey;
}

export interface Unseen {
  /** Metres within which it can be hinted at and picked. */
  readonly within: number;
  /** The home whose stars are around it (Home.key and its place), and the cell there that it is of. */
  readonly key: string;
  readonly home: Place;
  readonly cell: readonly [number, number, number];
}

/** An object of a catalogue, by the name that lasts: a star's HYG number, or a galaxy's key. */
export interface CatalogueKey { readonly kind: 'star' | 'galaxy'; readonly key: number | string }

/** An object of a catalogue that is not a place yet: enough to list it. Visits makes a place of it when it is chosen. */
export interface CatalogueEntry extends Pick<Place, 'name' | 'aliases' | 'origin' | 'position' | 'radius' | 'closest'> {
  readonly catalogue: CatalogueKey;
  readonly body?: undefined;
  readonly galaxy?: undefined;
  readonly empty?: undefined;
}

/** Anything that can be listed and gone to. */
export type Destination = Place | CatalogueEntry;
export const isPlace = (goal: Destination): goal is Place => 'arrival' in goal;

/** The one interface shared by catalogues, handcrafted places and procedural generation. */
export interface Provider {
  places(): readonly Place[];
}

export const UP: Vec3 = [0, 1, 0];

/** A place with the cloud of a young pulsar round it. */
export type Winded = Place & { readonly wind: Wind };

export type Nebulous = Place & { readonly nebula: Nebula };
