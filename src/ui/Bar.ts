import type { Hand } from '../flight/input';
import { multipleText, TOP_EXPONENT } from '../home/numbers';
import { Gestures, listenToPointer } from './pointer';
import { onPress } from './press';
import type { Speed } from './speed';

const LINGER = 4000; // milliseconds after the mouse last moved until the bar fades
const SAID = 5000; // milliseconds that the line above it stays
const PULSE = 1000; // milliseconds that Forward flies on a click alone, as a screen reader sends
const NOTHING = 'Nothing there. Click a star or planet first.';

const ICONS = {
  fly: 'M5 12h13M13 6l6 6-6 6', warp: 'M9 9L3 3M15 9l6-6M9 15l-6 6M15 15l6 6M11.5 12h1', stop: 'M7 7h10v10H7z', forward: 'M12 19V6M6 11l6-6 6 6', slower: 'M6 12h12',
  faster: 'M6 12h12M12 6v12', destinations: 'M8 7h11M8 12h11M8 17h11M4 7h.5M4 12h.5M4 17h.5',
  help: 'M9 9a3 3 0 1 1 4 3q-1 .5-1 2M12 18h.01', field: 'M12 3v18M12 7C2 3 2 21 12 17M12 7c10-4 10 14 0 10',
  light: 'M3 8h7M2 12h11M3 16h7M17 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6',
  mute: 'M4 9h4l5-4v14l-5-4H4zM16 9q2 3 0 6M19 6q4 6 0 12', unmute: 'M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6',
};
type Icon = keyof typeof ICONS;

export interface BarActions { fly(): void; warp(): void; slower(): void; faster(): void; field(): void; light(): void; lightSlower(): void; lightFaster(): void; destinations(): void; sound(): void; help(): void }

/** The buttons at the bottom, for playing with the mouse alone. */
export class Bar {
  private readonly says = document.createElement('p');
  private readonly buttons = document.createElement('div');
  private readonly pace = document.createElement('span');
  private readonly paceName = document.createElement('span');
  /** Opens the help card. It alone stays in sight when the bar fades. */
  readonly helpButton: HTMLElement;
  private readonly fly: HTMLElement;
  private readonly slower: HTMLElement;
  private readonly faster: HTMLElement;
  /** Shown only beside a neutron star. */
  private readonly field: HTMLElement;
  private offered = '';
  /** Flying at the speed of light, or not. */
  readonly lightButton: HTMLElement;
  private shining = false;
  /** Over the buttons while at light speed: how many times light speed, with a button on each side to change it. */
  private readonly stepper = document.createElement('div');
  private readonly multiple = document.createElement('span');
  private readonly actual = document.createElement('small');
  private readonly less: HTMLElement;
  private readonly more: HTMLElement;
  /** The buttons that are light speed's own. */
  readonly lightButtons: readonly HTMLElement[];
  private stepped = '';
  private readonly sound: HTMLElement;
  private heard = true;
  /** Forward held with the mouse, which looks round too, or from the keyboard. */
  private readonly mouse = new Gestures();
  private key = false;
  /** Flying forward for a moment, after a click alone. */
  private pulse: ReturnType<typeof setTimeout> | undefined;
  private jumping = false;
  private flying?: boolean;
  private shown = '';
  private fading: ReturnType<typeof setTimeout> | undefined;
  private saying: ReturnType<typeof setTimeout> | undefined;
  /** What the line above says for some seconds, and otherwise. */
  private said = '';
  private hinted = '';

  constructor(private readonly element: HTMLElement, actions: BarActions, private readonly speed: Speed) {
    this.says.role = 'status';
    this.buttons.role = 'toolbar';
    this.buttons.ariaLabel = 'Flight controls';
    this.pace.className = 'pace';
    this.pace.append(this.paceName, Object.assign(document.createElement('kbd'), { textContent: '(wheel)' }));
    this.fly = this.button('fly', 'Fly there', actions.fly, 'F');
    const warp = this.button('warp', 'Warp', actions.warp, 'R');
    warp.title = 'Warp there';
    const forward = this.button('forward', 'Forward', undefined, 'W');
    this.slower = this.button('slower', 'Slower', actions.slower);
    this.faster = this.button('faster', 'Faster', actions.faster);
    this.field = this.button('field', 'Field', actions.field, 'L');
    this.field.title = 'Show the magnetic field';
    this.field.hidden = true;
    this.lightButton = this.button('light', 'Light speed', actions.light, 'X');
    this.lightButton.title = 'Fly at light speed, or many times it';
    this.lightButton.ariaPressed = 'false';
    this.less = this.button('slower', 'Ten times slower', actions.lightSlower, '-');
    this.more = this.button('faster', 'Ten times faster', actions.lightFaster, '+');
    for (const one of [this.less, this.more]) one.querySelector('.word')!.remove();
    this.lightButtons = [this.lightButton, this.less, this.more];
    this.stepper.className = 'light';
    this.stepper.hidden = true;
    const words = document.createElement('p');
    this.multiple.ariaLive = 'polite';
    words.append(this.multiple, this.actual);
    this.stepper.append(this.less, words, this.more);
    const destinations = this.button('destinations', 'Destinations', actions.destinations, 'M');
    this.sound = this.button('mute', 'Mute', actions.sound, 'V');
    this.helpButton = this.button('help', 'Help', actions.help, 'H');
    this.helpButton.className = 'help';
    this.helpButton.setAttribute('aria-controls', 'help');
    // Or the press takes the keyboard from the open list, which closes it, and the click opens it again.
    destinations.addEventListener('mousedown', (event) => event.preventDefault());
    this.buttons.append(this.fly, warp, forward, this.slower, this.pace, this.faster, this.lightButton, this.field, destinations, this.sound, this.helpButton);
    element.replaceChildren(this.says, this.stepper, this.buttons);
    this.holdForward(forward);
    addEventListener('pointermove', () => this.wake());
    // A press on the faded bar only wakes it. The click of a finger's tap is aimed once the buttons are back.
    let unseen = false;
    addEventListener('pointerdown', (event) => {
      unseen = this.buttons.classList.contains('faded') && !this.helpButton.contains(event.target as Node)
        && !this.stepper.contains(event.target as Node);
      this.wake();
    });
    element.addEventListener('click', (event) => {
      if (!unseen || event.detail === 0) return;
      event.stopPropagation();
      // As after any press: a button touched while unseen does not keep the keyboard.
      (event.target as Element).closest('button')?.blur();
    }, { capture: true });
    this.buttons.addEventListener('focusin', () => this.wake());
    this.wake();
  }

  /** The Forward button, read as the mouse and keys are. */
  get hand(): Hand {
    const { mouse } = this, held = () => this.key || this.pulse !== undefined;
    return { get forward() { return mouse.forward || held(); }, take: () => mouse.take() };
  }

  /** Call it every frame. It touches the page only when something changes. */
  show(flying: boolean, jumping: boolean): void {
    if (jumping) this.drop();
    if (jumping !== this.jumping) {
      this.jumping = jumping;
      this.element.style.visibility = jumping ? 'hidden' : '';
    }
    const shown = `${flying} ${this.speed.name}`;
    if (shown === this.shown) return;
    this.shown = shown;
    if (flying !== this.flying) {
      this.flying = flying;
      this.label(this.fly, flying ? 'stop' : 'fly', flying ? 'Stop' : 'Fly there', 'F');
    }
    // An automatic flight keeps its own pace.
    this.paceName.textContent = this.speed.name;
    this.pace.ariaDisabled = String(flying);
    this.slower.ariaDisabled = String(flying || this.speed.slowest);
    this.faster.ariaDisabled = String(flying || this.speed.fastest);
  }

  /** Call it every frame: whether the button for the field is there, and whether the field is on. */
  offerField(offered: boolean, on: boolean): void {
    const now = `${offered} ${on}`;
    if (now === this.offered) return;
    this.offered = now;
    this.field.hidden = !offered;
    this.field.ariaPressed = String(on);
    if (offered) this.wake();
  }

  /**
   * Call it every frame: whether the ship is at light speed, the power of ten times it that is chosen, and how many
   * times light speed it really flies, which differs while it changes over or comes to rest.
   */
  showLight(on: boolean, exponent: number, times: number): void {
    const chosen = 10 ** exponent;
    const now = on && Math.abs(times / chosen - 1) > 0.005 ? `now ${multipleText(times)}×` : '';
    const stepped = `${on} ${exponent} ${now}`;
    if (stepped !== this.stepped) {
      this.stepped = stepped;
      this.stepper.hidden = !on;
      const text = `${multipleText(chosen)}× light speed`;
      if (this.multiple.textContent !== text) this.multiple.textContent = text;
      this.actual.textContent = now;
      this.less.ariaDisabled = String(exponent === 0);
      this.more.ariaDisabled = String(exponent === TOP_EXPONENT);
    }
    if (on === this.shining) return;
    this.shining = on;
    this.lightButton.ariaPressed = String(on);
    this.wake();
  }

  /** Call it every frame: whether sound is wanted. */
  showSound(on: boolean): void {
    if (on === this.heard) return;
    this.heard = on;
    this.label(this.sound, on ? 'mute' : 'unmute', on ? 'Mute' : 'Unmute', 'V');
  }

  /** Other words are where the hint would be. */
  get covered(): boolean { return !!this.said; }

  sayNothingThere(): void { this.say(NOTHING); }

  /** Says it above the buttons for some seconds, in place of any hint. */
  say(text: string): void {
    clearTimeout(this.saying);
    this.said = text;
    this.write();
    this.saying = setTimeout(() => { this.said = ''; this.write(); }, SAID);
  }

  /** Call it every frame with the hint to show, or nothing. The buttons stay while there is one. */
  hint(text: string): void {
    if (text === this.hinted) return;
    this.hinted = text;
    this.write();
    this.wake();
  }

  private write(): void {
    const text = this.said || this.hinted;
    if (this.says.textContent !== text) this.says.textContent = text;
  }

  private button(icon: Icon, word: string, action: () => void = () => {}, key?: string): HTMLElement {
    const button = document.createElement('button');
    button.type = 'button';
    this.label(button, icon, word, key);
    onPress(button, action);
    return button;
  }

  private label(button: HTMLElement, icon: Icon, word: string, key?: string): void {
    button.ariaLabel = word;
    if (key) button.ariaKeyShortcuts = key;
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[icon]}"/></svg><span><span class="word">${word}</span>${key ? ` <kbd>(${key})</kbd>` : ''}</span>`;
  }

  private holdForward(button: HTMLElement): void {
    button.title = 'Hold to fly where you look';
    // The primary button on this one does what the right one does on the view.
    listenToPointer(button, this.mouse, undefined, (held) => (held & 1 ? 2 : 0));
    // Space or Enter is down, or its click is still to come: Space's comes after its release.
    let keyed = false;
    const pressing = (event: KeyboardEvent) => event.code === 'Space' || event.key === 'Enter';
    const release = () => { this.key = keyed = false; };
    button.addEventListener('keydown', (event) => {
      if (!pressing(event)) return;
      keyed = true;
      if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) this.key = true;
    });
    button.addEventListener('keyup', (event) => { if (pressing(event)) this.key = false; });
    button.addEventListener('click', (event) => {
      if (event.detail === 0 && !keyed) {
        clearTimeout(this.pulse);
        this.pulse = setTimeout(() => { this.pulse = undefined; }, PULSE);
      }
      keyed = false;
    });
    button.addEventListener('blur', release);
    addEventListener('blur', release);
  }

  /** Lets go of Forward. */
  private drop(): void {
    this.mouse.cancel();
    this.key = false;
    clearTimeout(this.pulse);
    this.pulse = undefined;
  }

  /** Shows the bar, and fades it after a while unless it is in use. */
  private wake(): void {
    clearTimeout(this.fading);
    this.buttons.classList.remove('faded');
    this.fading = setTimeout(() => {
      if (this.hinted || this.mouse.pressed || this.key || this.buttons.matches(':hover') || this.buttons.querySelector(':focus-visible')) this.wake();
      else this.buttons.classList.add('faded');
    }, LINGER);
  }
}
