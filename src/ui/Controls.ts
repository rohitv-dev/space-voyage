import type { FlightInput } from '../flight/flight';
import { flightInput, LOOK, type HandInput } from '../flight/input';
import { HeartOffer, type Heart } from '../game/heart';
import type { Voyage } from '../game/Voyage';
import { LIGHT } from '../home/numbers';
import { HomeView } from '../home/View';
import type { QualitySettings } from '../render/QualitySettings';
import { sagittariusA, saturn } from '../world/handcrafted';
import type { Destination } from '../world/types';
import { neutronBeside, SHOWN_WITHIN } from '../world/magneticField';
import { guarded } from './actions';
import { Bar } from './Bar';
import type { Destinations } from './Destinations';
import { HeartButton } from './HeartButton';
import { Help } from './help';
import { Hints } from './hints';
import { browsersKey, keyAction, listenForKeys } from './keys';
import { isDark, UNSEEN } from '../game/lookedAt';
import { Markers } from './Markers';
import { Gestures, listenToPointer } from './pointer';
import { onPress } from './press';
import { Seen } from './seen';
import { Speed } from './speed';
import { mayWelcome, newcomer, Start, type Visit } from './Start';

/** Everything on screen that takes input, hidden together for tools and when nothing more can be drawn. */
export const CONTROLS = ['#panels', '#label', '#destinations', '#heart', '#bar', '#sights', '#home'];
/** The line by a lone black hole, where the hints are. */
export const BENDING = 'Something unseen is bending the starlight here';
/** The same by one that a little gas lights. */
export const BENDING_LIT = 'A black hole with a little hot gas is bending the starlight here';
/** What the words beside a marked object must not cover. */
const COVERED = ['#bar [role=toolbar]', '#bar [role=status]:not(:empty)', '#bar .light:not([hidden])', '#start', '#help', '#label', '#heart', '#destinations', '#journal-button', '#journal', '#system-button', '#system-map', '#home-words', '#bookmarks-bar .toggle', '#bookmarks-bar .list', '#bookmarks'];

export interface Game {
  readonly voyage: Voyage;
  readonly canvas: HTMLCanvasElement;
  readonly destinations: Destinations;
  readonly quality: QualitySettings;
  showQuality(): void;
  /** Nothing more can be drawn. */
  stopped(): boolean;
  /** A jump is going on. */
  jumping(): boolean;
  /** Turns to it, then jumps there by the warp. */
  warp(goal: Destination): void;
  /** Photo mode is open, and the keys are its own. */
  photographing(): boolean;
  readonly visit: Visit;
  /** The field lines of neutron stars. */
  readonly field: { on: boolean };
  /** Whether the player wants sound. */
  readonly sound: { readonly on: boolean; toggle(): void };
  /** Whether drawing is held near 60 frames a second. */
  readonly frameRate: { readonly capped: boolean; toggle(): void };
}

const element = (selector: string) => document.querySelector<HTMLElement>(selector)!;
export const avoid = () => COVERED.flatMap((selector) => {
  const one = document.querySelector(selector);
  return one?.checkVisibility({ visibilityProperty: true }) ? [one.getBoundingClientRect()] : [];
});

/** Joins keys, mouse and buttons to the game. */
export class Controls {
  private readonly speed = new Speed();
  private readonly mouse = new Gestures();
  private readonly heart = new HeartOffer();
  /** The black hole offered now, for the button and its key. */
  private offered?: Heart;
  /** Beside a neutron star, its field can be switched, by the button and its key. */
  private magnetic = false;
  private readonly heartButton: HeartButton;
  private readonly bar: Bar;
  private readonly markers: Markers;
  private readonly input: (seconds: number) => HandInput;
  private readonly start: Start;
  private readonly help: Help;
  private readonly hints: Hints;
  private readonly soundSetting = element('#sound-setting');
  private readonly home: HomeView;
  /** The last key pressed ended light speed, so that it does nothing more as F or Esc. */
  private keyEnded = false;
  /** Since the last frame: pixels the mouse turned the view by. */
  private turned = 0;
  /** The player is flying by hand. */
  private flying = false;

  constructor(private readonly game: Game) {
    const { voyage, canvas, destinations, quality } = game;
    const seen = new Seen();
    this.hints = new Hints(seen);
    const ready = () => !game.stopped() && !game.jumping();
    const list = () => [voyage.listedPlaces, voyage.flight.position] as const;
    const flyToSelected = () => { if (this.markers.selected) voyage.flyTo(this.markers.selected); };
    const actions = guarded(ready, {
      flyOrStop: () => {
        if (this.keyEnded) return;
        const goal = voyage.trip || voyage.liningUp ? undefined : voyage.lookedAt();
        if (goal) voyage.flyTo(goal); else voyage.stop();
      },
      light: () => {
        if (voyage.atLightSpeed) return voyage.stop();
        voyage.startLight();
      },
      lightSlower: () => { if (voyage.atLightSpeed) voyage.stepLight(-1); },
      lightFaster: () => { if (voyage.atLightSpeed) voyage.stepLight(1); },
      // The button: to what was clicked, or else to what is in the middle of the view.
      fly: () => {
        if (voyage.trip || voyage.liningUp) return voyage.stop();
        const goal = this.markers.selected ?? voyage.lookedAt();
        if (goal) voyage.flyTo(goal); else this.bar.sayNothingThere();
      },
      flyToSelected,
      warp: () => {
        const goal = this.markers.selected ?? voyage.lookedAt();
        if (goal) game.warp(goal); else this.bar.sayNothingThere();
      },
      blackHole: () => { if (this.offered) voyage.flyTo(this.offered.hole); },
      field: () => { if (this.magnetic) game.field.on = !game.field.on; },
      destinations: () => { help.close(); destinations.toggle(...list()); },
      performance: () => { element('#overlay').hidden = !element('#overlay').hidden; },
      quality: () => {
        quality.next();
        game.showQuality();
        this.bar.say(`Quality: ${quality.label}`);
      },
      slower: () => { if (!voyage.trip) this.speed.step(-1); },
      faster: () => { if (!voyage.trip) this.speed.step(1); },
    });
    // The help can be asked for, and put away, during a jump too.
    const all = {
      ...actions,
      ...guarded(() => !game.stopped(), {
        sound: () => game.sound.toggle(),
        help: () => {
          if (help.isOpen) return help.close();
          destinations.close();
          help.open();
        },
        // Stops a flight, else closes the help, else clears. With the keyboard in the help, it closes that first.
        // The list keeps its own Escape to itself.
        escape: () => {
          if (this.keyEnded) return;
          if (!help.isOpen) this.start.close(); // the help is in front of it
          if ((voyage.trip || voyage.liningUp) && !help.focused) voyage.stop(); else if (help.isOpen) help.close(); else this.markers.clear();
        },
      }),
    };
    this.bar = new Bar(element('#bar'), all, this.speed);
    // The actions above reach the card only when used, by which time it is here.
    const help = this.help = new Help(element('#help'), this.bar.helpButton);
    onPress(element('#help .close'), () => help.close());
    onPress(element('#help summary'), () => {});
    for (const page of ['play', 'settings'] as const) onPress(element(`#help [data-page="${page}"]`), () => help.turn(page));
    onPress(element('#sound-button'), all.sound);
    const showFrameRate = () => { element('#frame-rate').textContent = game.frameRate.capped ? 'about 60' : 'as the screen'; };
    showFrameRate();
    onPress(element('#frame-button'), () => { game.frameRate.toggle(); showFrameRate(); });
    onPress(element('#quality-button'), all.quality);
    onPress(element('#performance'), all.performance);
    this.start = new Start(element('#start'), seen, guarded(ready, {
      saturn: () => voyage.flyTo(saturn), blackHole: () => voyage.flyTo(sagittariusA), look: () => {},
    }));
    if (mayWelcome(game.visit, seen)) this.start.show();
    this.home = new HomeView(element('#home'));
    // Any key ends light speed, except in photo mode. Heard first, before a panel keeps it to itself. Its own key and
    // button toggle it, those that change its multiple leave it on, and so does Shift, which types + on some keyboards.
    // Keys meant for the browser or the system leave it on too.
    addEventListener('keydown', (event) => {
      const action = keyAction(event);
      const own = action === 'light' || action === 'lightSlower' || action === 'lightFaster' || event.key === 'Shift' || browsersKey(event)
        || (this.bar.lightButtons.includes(event.target as HTMLElement) && (event.code === 'Space' || event.key === 'Enter'));
      this.keyEnded = !game.photographing() && voyage.atLightSpeed && !event.repeat && !own;
      if (this.keyEnded) voyage.stop();
    }, true);
    canvas.addEventListener('pointerdown', () => { if (voyage.atLightSpeed) voyage.stop(); });
    listenForKeys(all);
    this.heartButton = new HeartButton(element('#heart'), actions.blackHole);
    this.markers = new Markers(element('#sights'), canvas, voyage, actions.flyToSelected, avoid);
    listenToPointer(canvas, this.mouse, (click, x, y) => {
      if (click === 'double') actions.flyToSelected(); // what the first click selected
      else if (!game.visit.clean && ready()) this.markers.select(x, y);
    });
    canvas.addEventListener('wheel', (event) => {
      if (!event.ctrlKey && !voyage.trip && !game.jumping()) this.speed.wheel(event.deltaY, event.deltaMode);
    }, { passive: true });
    this.input = flightInput([this.mouse, this.bar.hand]);
  }

  /** What the player asks for. Call it once per frame. */
  read(seconds: number): FlightInput {
    const input = this.input(seconds);
    this.flying = input.move.some(Boolean);
    // Moving, rolling or turning by the arrow keys is looking around by oneself: the same press already does it.
    if (this.flying || input.turn[2] || input.byArrows) this.start.close();
    // Not in a jump, nor what was dragged during one, which is read and dropped as it ends.
    if (seconds && !this.game.jumping()) this.turned += Math.hypot(input.turn[0], input.turn[1]) / LOOK;
    return { ...input, pace: this.speed.pace };
  }

  /** Brings the buttons and markers up to date. Call it every frame. */
  frame(now: number): void {
    const { voyage, visit, destinations } = this.game;
    const jumping = this.game.jumping(), stopped = this.game.stopped();
    const off = visit.clean || stopped || jumping;
    destinations.refresh(now, voyage.flight.position);
    this.offered = off ? undefined : this.heart.offer(voyage);
    this.heartButton.show(this.offered?.galaxy, this.offered?.hole);
    if (jumping) this.mouse.cancel();
    // Lining up for a warp is under way as a flight is: the same button stops it.
    const going = !!voyage.trip || voyage.liningUp;
    if (going || jumping) this.start.close();
    this.bar.show(going, jumping);
    const beside = off ? undefined : neutronBeside(voyage.places, voyage.flight.position);
    this.magnetic = !!beside && beside.distance < SHOWN_WITHIN;
    this.bar.offerField(this.magnetic, this.game.field.on);
    this.bar.showSound(this.game.sound.on);
    const heard = this.game.sound.on ? 'on' : 'off';
    if (this.soundSetting.textContent !== heard) this.soundSetting.textContent = heard;
    this.bar.showLight(voyage.atLightSpeed, voyage.lightExponent, voyage.speed / LIGHT);
    const short = voyage.stoppedShort;
    if (short) this.bar.say(`Stopped short of ${isDark(short) ? UNSEEN : short.name}`);
    voyage.stoppedShort = undefined;
    const said = this.home.frame(now, {
      flight: voyage.flight, places: voyage.places, space: voyage.space, light: voyage.atLightSpeed, speed: voyage.speed, off,
      canSay: !this.start.isUp, avoid,
    });
    if (said) this.bar.say(said);
    // Before the markers, which drop a selection as a flight starts.
    const unseen = off ? undefined : voyage.unseen;
    const hint = this.hints.frame(now, {
      blocked: !newcomer(visit) || this.start.isUp || jumping || stopped || destinations.isOpen || this.help.isOpen,
      trip: !!voyage.trip, turned: this.turned, selected: !!this.markers.selected, flying: this.flying && !jumping,
      covered: this.bar.covered || !!unseen,
    });
    this.bar.hint(unseen ? (isDark(unseen) ? BENDING : BENDING_LIT) : hint);
    this.turned = 0;
    this.markers.frame(now, off, this.mouse.pressed, unseen);
  }
}
