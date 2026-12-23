import type { Position } from '../space/frames';
import { boötesVoid } from '../world/handcrafted';
import type { Place } from '../world/types';
import { groupPlaces, metresTo } from './groups';
import { distanceText, originMark } from './words';

const VOID_NOTE = 'One unbroken flight, about 90 seconds from Earth';

function make(tag: string, className: string, text = ''): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/** The list of places to fly to. The game goes on behind it. */
export class Destinations {
  private buttons: HTMLElement[] = [];
  /** Keys pressed while the list had them. */
  private readonly pressed = new Set<string>();

  constructor(private readonly element: HTMLElement, private readonly onChoose: (place: Place) => void) {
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
    this.buttons = [];
    this.element.replaceChildren(...groupPlaces(places).map((group) => {
      const section = make('section', '');
      section.role = 'group';
      section.ariaLabel = group.title;
      section.append(make('h2', '', group.title), ...group.places.map((place) => this.button(place, at)));
      return section;
    }));
    this.element.scrollTop = 0;
    this.element.classList.add('open');
    this.buttons[0]?.focus();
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

  private button(place: Place, at: Position): HTMLElement {
    const mark = originMark(place), distance = distanceText(metresTo(place, at));
    const button = make('button', '');
    button.append(make('span', 'name', place.name), make('span', 'mark', mark), make('span', 'distance', distance));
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

  /** Enter needs no code here: the browser turns it into a click. */
  private keyDown(event: KeyboardEvent): void {
    event.stopPropagation();
    const step = event.code === 'ArrowDown' ? 1 : event.code === 'ArrowUp' ? -1 : 0;
    if (step) {
      event.preventDefault();
      this.moveBy(step);
    }
    if (event.repeat) {
      // A key still held from flying, such as Space, must not choose anything.
      event.preventDefault();
      return;
    }
    this.pressed.add(event.code);
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Escape' || event.code === 'KeyM') this.close();
  }

  private moveBy(step: number): void {
    const { buttons } = this, now = buttons.indexOf(document.activeElement as HTMLElement);
    const next = now < 0 ? 0 : (now + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }
}
