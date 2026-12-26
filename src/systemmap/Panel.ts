import { displacement, type Position } from '../space/frames';
import { length, type Vec3 } from '../space/vec3';
import { distanceText, nameInside } from '../ui/words';
import type { Place } from '../world/types';
import { mapOf, planetType, shortName, type PlanetSystem } from './model';

const SVG = 'http://www.w3.org/2000/svg';
/** The radius of the outermost orbit, in the map's own units, of which it is 240 across. */
const OUTER = 100;
/** The ship is at a planet when this near it on the map, in its units. */
const AT = 6;
const HINT_STAYS = 9000; // milliseconds
const HINTED = 'space-voyage-system-hint';

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function makeButton(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const button = make('button', className, text);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function draw<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

/** A body's colour, lifted so that the darkest shows on the dark map. */
const paint = (colour: Vec3): string => `rgb(${colour.map((one) => Math.round(255 * (0.3 + 0.7 * one))).join(' ')})`;

/** Writes only what has changed. */
function write(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** One planet's parts, kept while the system is the same. */
interface Shown {
  place: Place;
  readonly orbit: SVGCircleElement;
  readonly mark: SVGGElement;
  readonly label: SVGTextElement;
  readonly row: HTMLButtonElement;
  readonly distance: HTMLElement;
}

export interface Ways {
  busy(): boolean;
  go(place: Place): void;
}

/** The map and list of a star's planets: its button, a hint shown once, and the panel. The game goes on behind it. */
export class Panel {
  private readonly offer = make('div');
  private readonly button = makeButton('', 'Planets ', () => { if (!this.ways.busy()) this.open(); });
  /** Always inside the offer, so that screen readers hear it change. */
  private readonly hint = make('p');
  private readonly element = make('section');
  private readonly title = make('h2');
  private readonly map = draw('svg', { viewBox: '-120 -120 240 240', 'aria-hidden': 'true' });
  private readonly ship = draw('g', { class: 'ship' });
  private readonly list = make('ul');
  /** By name. An imagined planet may be made again as a new place with the same name. */
  private readonly shown = new Map<string, Shown>();
  private system?: PlanetSystem;
  private drawn = '';
  private hintTimer?: ReturnType<typeof setTimeout>;
  private hinted = false;
  /** While the parts are made anew: that takes the keyboard from them, which must not close the panel. */
  private moving = false;
  /** Keys pressed while the panel had them. */
  private readonly pressed = new Set<string>();

  constructor(private readonly ways: Ways) {
    const { offer, button, hint, element, title, map, list } = this;
    offer.id = 'system-button';
    offer.hidden = true;
    button.append(make('kbd', '', 'N'));
    hint.role = 'status';
    offer.append(button, hint);
    try { this.hinted = !!localStorage.getItem(HINTED); } catch { /* it is shown again next time */ }

    element.id = 'system-map';
    element.ariaLabel = 'System map';
    element.tabIndex = -1;
    const header = make('header');
    header.append(title, makeButton('close', 'Close', () => this.close()));
    const picture = make('figure');
    picture.append(map, make('figcaption', '', 'Seen from above the orbits. Distances are squeezed to fit.'));
    const body = make('div', 'body');
    body.append(picture, list);
    element.append(header, body);

    element.addEventListener('keydown', (event) => this.keyDown(event));
    element.addEventListener('keyup', (event) => {
      // Flight must still hear the release of a key that was held before the panel opened.
      if (this.pressed.delete(event.code)) event.stopPropagation();
    });
    // As the journal: a click outside closes it, switching to another window does not.
    element.addEventListener('focusout', (event) => {
      if (!this.moving && !element.contains(event.relatedTarget as Node | null) && document.hasFocus()) this.close();
    });
    addEventListener('focusin', (event) => { if (!element.contains(event.target as Node)) this.close(); });
    document.body.append(offer, element);
  }

  get isOpen(): boolean { return this.element.classList.contains('open'); }

  open(): void {
    // Never over the help or the list of places.
    if (this.isOpen || !this.system || document.querySelector('#help:not([hidden]), #destinations.open')) return;
    this.hush();
    this.element.classList.add('open');
    this.element.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.element.classList.remove('open');
    this.pressed.clear();
    // Give the keyboard back to flight.
    if (this.element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  toggle(): void {
    if (this.isOpen) this.close(); else this.open();
  }

  /** Brings it up to date. system: the one that is here, if any. */
  show(system: PlanetSystem | undefined, ship: Position): void {
    this.system = system;
    this.offer.hidden = !system;
    if (!system) {
      this.close();
      return this.hush();
    }
    const names = [system.star.name, ...system.planets.map((planet) => planet.name)].join('\n');
    if (names !== this.drawn) {
      this.drawn = names;
      this.build(system);
    }
    this.suggest();
    this.update(system, ship);
  }

  /** The hint, once, and not while the first choice is up. */
  private suggest(): void {
    if (this.hinted || document.querySelector('#start:not([hidden]), #help:not([hidden]), #destinations.open')) return;
    this.hinted = true;
    try { localStorage.setItem(HINTED, '1'); } catch { /* it is shown again next time */ }
    this.hint.textContent = 'The planets here lie far apart. Open Planets to find them.';
    this.hintTimer = setTimeout(() => this.hush(), HINT_STAYS);
  }

  private hush(): void {
    clearTimeout(this.hintTimer);
    this.hint.textContent = '';
  }

  private build(system: PlanetSystem): void {
    const { map, list, element } = this;
    const held = element.contains(document.activeElement);
    this.moving = true;
    this.shown.clear();
    write(this.title, `Planets of ${nameInside(system.star)}`);

    const orbits = draw('g'), marks = draw('g');
    const star = draw('circle', { class: 'star', r: 7, fill: paint(system.star.body!.colour) });
    this.ship.replaceChildren(draw('circle', { r: 8 }), draw('path', { d: 'M0 -6L5 5L0 2L-5 5Z' }), draw('text'));
    this.ship.lastElementChild!.textContent = 'you';

    const rows = system.planets.map((place) => {
      const { name } = place;
      const fly = () => this.fly(name);
      const orbit = draw('circle', { class: 'orbit' });
      const mark = draw('g', { class: 'planet' });
      const tip = draw('title');
      tip.textContent = name;
      const label = draw('text', { y: 3 });
      label.textContent = shortName(system, place);
      mark.append(tip, draw('circle', { class: 'reach', r: 11 }),
        draw('circle', { r: planetType(place).endsWith('giant') ? 4.5 : 3, fill: paint(place.body!.colour) }), label);
      mark.addEventListener('click', fly);
      orbits.append(orbit);
      marks.append(mark);

      const row = makeButton('row', '', fly);
      const distance = make('span', 'distance');
      const type = planetType(place) + (place.origin === 'imagined' ? ' · imagined' : '');
      row.append(make('span', 'name', name), distance, make('span', 'type', type));
      // The one with the keyboard or the mouse shows on the map.
      for (const [on, lit] of [['focus', true], ['blur', false], ['pointerenter', true], ['pointerleave', false]] as const) {
        row.addEventListener(on, () => mark.classList.toggle('lit', lit));
      }
      this.shown.set(name, { place, orbit, mark, label, row, distance });
      const item = make('li');
      item.append(row);
      return item;
    });
    map.replaceChildren(orbits, star, marks, this.ship);
    list.replaceChildren(...rows);
    // Keep the keyboard in the panel.
    if (held) element.focus();
    this.moving = false;
  }

  private update(system: PlanetSystem, ship: Position): void {
    const { planets, ship: own } = mapOf(system, ship);
    // At a planet the arrow would cover it: a ring round it says the same.
    const away = (one: { x: number; y: number }) => Math.hypot(one.x - own.x, one.y - own.y) * OUTER;
    const nearest = planets.reduce((best, one) => (away(one) < away(best) ? one : best));
    const at = away(nearest) < AT ? nearest : undefined;
    system.planets.forEach((place, i) => {
      const shown = this.shown.get(place.name)!, { x, y, radius } = planets[i];
      shown.place = place;
      shown.orbit.setAttribute('r', (radius * OUTER).toFixed(1));
      shown.mark.setAttribute('transform', `translate(${(x * OUTER).toFixed(1)} ${(y * OUTER).toFixed(1)})`);
      // The name goes inwards, so that it stays on the map.
      const gap = planets[i] === at ? 11 : 7;
      shown.label.setAttribute('x', String(x > 0.3 ? -gap : gap));
      shown.label.setAttribute('text-anchor', x > 0.3 ? 'end' : 'start');
      write(shown.distance, distanceText(length(displacement(ship, place.position))));
    });
    const mark = at ?? own;
    this.ship.setAttribute('transform', `translate(${(mark.x * OUTER).toFixed(1)} ${(mark.y * OUTER).toFixed(1)})`);
    this.ship.classList.toggle('at', !!at);
    this.ship.classList.toggle('outside', own.outside);
    // Its words stay on the map: above it in the lower half, and reaching inwards near the sides.
    const words = this.ship.lastElementChild!, side = Math.abs(own.x) > 0.6 ? Math.sign(own.x) : 0;
    words.setAttribute('x', String(5 * side));
    words.setAttribute('y', own.y > 0 ? (at ? '-12' : '-10') : at ? '17' : '14');
    words.setAttribute('text-anchor', side > 0 ? 'end' : side < 0 ? 'start' : 'middle');
    write(words, own.outside ? 'you, further out' : 'you');
  }

  private fly(name: string): void {
    const shown = this.shown.get(name);
    if (!shown || this.ways.busy()) return;
    // Out of the way of the flight, and the keyboard back to it: the panel keeps every key to itself.
    this.close();
    this.ways.go(shown.place);
  }

  private keyDown(event: KeyboardEvent): void {
    // Photo mode's key passes on to it, once the panel is out of the way.
    if (event.code === 'KeyT' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) return this.close();
    event.stopPropagation();
    // A key still held from flying, such as W or Space, must not choose anything.
    if (event.repeat && !this.pressed.has(event.code)) {
      event.preventDefault();
      return;
    }
    this.pressed.add(event.code);
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.code === 'ArrowDown' ? 1 : event.code === 'ArrowUp' ? -1 : 0;
    if (step) {
      event.preventDefault();
      const ring = [...this.shown.values()].map(({ row }) => row), now = ring.indexOf(document.activeElement as HTMLButtonElement);
      ring[now < 0 ? (step > 0 ? 0 : ring.length - 1) : (now + step + ring.length) % ring.length]?.focus();
    } else if (event.key === 'Escape' || (event.code === 'KeyN' && !event.repeat)) {
      event.preventDefault();
      this.close();
    }
  }
}
