import type { Position } from '../space/frames';
import { boötesVoid } from '../world/handcrafted';
import { plain, type Searchable } from '../world/matching';
import type { Destination } from '../world/types';
import { groupPlaces, metresTo } from './groups';
import { listed, searchAll } from './search';
import { distanceText, nameInside, originMark } from './words';

const VOID_NOTE = 'One unbroken flight, about 90 seconds from Earth';
const REFRESH = 500; // milliseconds between new distances while the list is open
const NOTHING = 'Nothing found by that name. Search the places in this list, or a real star or galaxy by name or catalogue number.';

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
  /** The button that flies, of every row, the one that jumps and the one that warps. */
  private buttons: HTMLElement[] = [];
  private jumps: HTMLElement[] = [];
  private warps: HTMLElement[] = [];
  private places: readonly Destination[] = [];
  private at!: Position;
  /** Writes each row's distance anew. */
  private rewrites: (() => void)[] = [];
  private written = 0;
  /** Keys pressed while the list had them. */
  private readonly pressed = new Set<string>();

  constructor(
    private readonly element: HTMLElement, private readonly onChoose: (place: Destination) => void,
    private readonly onJump: (place: Destination) => void, private readonly onWarp: (place: Destination) => void,
    private readonly catalogue?: Searchable,
  ) {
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

  open(places: readonly Destination[], at: Position): void {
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

  toggle(places: readonly Destination[], at: Position): void {
    if (this.isOpen) this.close(); else this.open(places, at);
  }

  /** Call it every frame: the game goes on behind the open list, so its distances are written anew. */
  refresh(now: number, at: Position): void {
    if (!this.isOpen || now - this.written < REFRESH) return;
    this.written = now;
    this.at = at;
    for (const rewrite of this.rewrites) rewrite();
  }

  /** Groups while the box is empty, otherwise one list, best first. */
  private render(): void {
    // Removing a result that has the keyboard would close the list.
    if (this.results.contains(document.activeElement)) this.input.focus();
    this.buttons = [];
    this.jumps = [];
    this.warps = [];
    this.rewrites = [];
    const query = this.input.value;
    const content = plain(query)
      ? searchAll(query, this.places, this.catalogue).map((place) => this.row(place))
      : groupPlaces(listed(this.places, this.catalogue)).map((group) => {
        const section = make('section', '');
        section.role = 'group';
        section.ariaLabel = group.title;
        section.append(make('h2', '', group.title), ...group.places.map((place) => this.row(place)));
        return section;
      });
    // Marks what Enter will choose.
    if (plain(query)) this.buttons[0]?.classList.add('first');
    this.nothing.textContent = content.length ? '' : NOTHING;
    this.results.replaceChildren(...content);
    this.results.scrollTop = 0;
  }

  private row(place: Destination): HTMLElement {
    const mark = originMark(place), distance = () => distanceText(metresTo(place, this.at));
    const button = make('button', ''), far = make('span', 'distance');
    button.append(make('span', 'name', place.name), far);
    // Nearly every place is real, so only the others say so, which keeps the list short. Screen readers hear both.
    if (place.origin === 'imagined') button.append(make('span', 'mark', mark));
    const note = place === boötesVoid ? VOID_NOTE : '';
    if (note) {
      button.classList.add('special');
      button.append(make('span', 'note', note));
    }
    const write = () => {
      const text = distance();
      if (far.textContent === text) return;
      far.textContent = text;
      button.ariaLabel = `${place.name}, ${mark}, ${text}${note && `. ${note}`}`;
    };
    write();
    this.rewrites.push(write);
    button.addEventListener('click', () => { this.close(); this.onChoose(place); });
    const jump = make('button', 'jump', 'Jump');
    jump.ariaLabel = `Jump to ${nameInside(place)}`;
    jump.addEventListener('click', () => { this.close(); this.onJump(place); });
    const warp = make('button', 'warp', 'Warp');
    warp.ariaLabel = `Warp to ${nameInside(place)}`;
    warp.addEventListener('click', () => { this.close(); this.onWarp(place); });
    this.buttons.push(button);
    this.jumps.push(jump);
    this.warps.push(warp);
    const row = make('div', 'row');
    row.append(button, jump, warp);
    return row;
  }

  /** Enter on a result needs no code here: the browser turns it into a click. With Shift it jumps. */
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
    const active = document.activeElement as HTMLElement, typing = active === this.input;
    const columns = [this.buttons, this.jumps, this.warps], column = columns.findIndex((one) => one.includes(active));
    const row = column < 0 ? -1 : columns[column].indexOf(active);
    if (event.key === 'Escape') this.close();
    else if (event.key === 'Enter' && typing) {
      event.preventDefault();
      if (plain(this.input.value)) (event.shiftKey ? this.jumps : this.buttons)[0]?.click();
    } else if (event.key === 'Enter' && event.shiftKey && row >= 0) {
      event.preventDefault();
      this.jumps[row].click();
    } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && row >= 0) {
      event.preventDefault();
      const next = column + (event.key === 'ArrowLeft' ? -1 : 1);
      columns[Math.min(columns.length - 1, Math.max(0, next))][row].focus();
    } else if (!typing && (event.key === 'Backspace' || (event.key.length === 1 && event.key !== ' '))) {
      this.input.focus(); // the character then lands there
    }
  }

  /** Up and down go round the box and the results, staying with the same kind of button. */
  private moveBy(step: number): void {
    const active = document.activeElement as HTMLElement;
    const column = [this.jumps, this.warps].find((one) => one.includes(active)) ?? this.buttons;
    const ring = [this.input, ...column], now = ring.indexOf(active);
    const next = now < 0 ? 0 : (now + step + ring.length) % ring.length;
    ring[next].focus();
  }
}
