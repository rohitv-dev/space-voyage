import type { Position } from '../space/frames';
import { boötesVoid } from '../world/handcrafted';
import type { Place } from '../world/types';
import { groupPlaces, metresTo } from './groups';
import { plain, searchPlaces } from './search';
import { distanceText, originMark } from './words';

const VOID_NOTE = 'One unbroken flight, about 90 seconds from Earth';
const NOTHING = 'Nothing found by that name. Only the places in this list can be searched so far.';

function make(tag: string, className: string, text = ''): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/** The list of places to fly to, with a box to find one by name. The game goes on behind it. */
export class Destinations {
  private readonly input = document.createElement('input');
  /** Always on the page, so that screen readers hear it change. */
  private readonly nothing = make('p', 'nothing');
  private readonly results = make('div', 'results');
  private buttons: HTMLElement[] = [];
  private places: readonly Place[] = [];
  private at!: Position;
  /** Keys pressed while the list had them. */
  private readonly pressed = new Set<string>();

  constructor(private readonly element: HTMLElement, private readonly onChoose: (place: Place) => void) {
    const { input } = this;
    input.type = 'text';
    input.placeholder = 'Type a name';
    input.ariaLabel = 'Find a destination by name';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.addEventListener('input', () => this.render());
    this.nothing.role = 'status';
    element.replaceChildren(input, this.nothing, this.results);
    element.tabIndex = -1; // a click between two places keeps the keyboard here
    element.addEventListener('keydown', (event) => this.keyDown(event));
    element.addEventListener('keyup', (event) => {
      // Flight must still hear the release of a key that was held before the list opened.
      if (this.pressed.delete(event.code)) event.stopPropagation();
    });
    // A click outside closes the list. Switching to another window does not.
    element.addEventListener('focusout', (event) => {
      if (!element.contains(event.relatedTarget as Node | null) && document.hasFocus()) this.close();
    });
  }

  get isOpen(): boolean { return this.element.classList.contains('open'); }

  open(places: readonly Place[], at: Position): void {
    if (this.isOpen || this.element.hidden) return;
    this.places = places;
    this.at = at;
    this.input.value = '';
    this.render();
    this.element.classList.add('open');
    this.input.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.element.classList.remove('open');
    this.pressed.clear();
    // Give the keyboard back to flight.
    if (this.element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  toggle(places: readonly Place[], at: Position): void {
    if (this.isOpen) this.close(); else this.open(places, at);
  }

  /** Groups while the box is empty, otherwise one list, best first. */
  private render(): void {
    // Removing a result that has the keyboard would close the list.
    if (this.results.contains(document.activeElement)) this.input.focus();
    this.buttons = [];
    const query = this.input.value;
    const content = plain(query)
      ? searchPlaces(query, this.places).map((place) => this.button(place))
      : groupPlaces(this.places).map((group) => {
        const section = make('section', '');
        section.role = 'group';
        section.ariaLabel = group.title;
        section.append(make('h2', '', group.title), ...group.places.map((place) => this.button(place)));
        return section;
      });
    // Marks what Enter will choose.
    if (plain(query)) this.buttons[0]?.classList.add('first');
    this.nothing.textContent = content.length ? '' : NOTHING;
    this.results.replaceChildren(...content);
    this.results.scrollTop = 0;
  }

  private button(place: Place): HTMLElement {
    const mark = originMark(place), distance = distanceText(metresTo(place, this.at));
    const button = make('button', '');
    button.append(make('span', 'name', place.name), make('span', 'distance', distance));
    // Nearly every place is real, so only the others say so, which keeps the list short. Screen readers hear both.
    if (place.origin === 'imagined') button.append(make('span', 'mark', mark));
    button.ariaLabel = `${place.name}, ${mark}, ${distance}`;
    if (place === boötesVoid) {
      button.classList.add('special');
      button.append(make('span', 'note', VOID_NOTE));
      button.ariaLabel += `. ${VOID_NOTE}`;
    }
    button.addEventListener('click', () => { this.close(); this.onChoose(place); });
    this.buttons.push(button);
    return button;
  }

  /** Enter on a result needs no code here: the browser turns it into a click. */
  private keyDown(event: KeyboardEvent): void {
    event.stopPropagation();
    // A key still held from flying, such as W or Space, must not type or choose anything.
    if (event.repeat && !this.pressed.has(event.code)) {
      event.preventDefault();
      return;
    }
    this.pressed.add(event.code);
    if (event.isComposing) return; // the keys belong to the input method
    const step = event.code === 'ArrowDown' ? 1 : event.code === 'ArrowUp' ? -1 : 0;
    if (step) {
      event.preventDefault();
      this.moveBy(step);
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const typing = document.activeElement === this.input;
    if (event.key === 'Escape') this.close();
    else if (event.key === 'Enter' && typing) {
      event.preventDefault();
      if (plain(this.input.value)) this.buttons[0]?.click();
    } else if (!typing && (event.key === 'Backspace' || (event.key.length === 1 && event.key !== ' '))) {
      this.input.focus(); // the character then lands there
    }
  }

  /** Up and down go round the box and the results. */
  private moveBy(step: number): void {
    const ring = [this.input, ...this.buttons], now = ring.indexOf(document.activeElement as HTMLElement);
    const next = now < 0 ? 0 : (now + step + ring.length) % ring.length;
    ring[next].focus();
  }
}
