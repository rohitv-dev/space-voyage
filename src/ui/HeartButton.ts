import type { Place } from '../world/types';
import { onPress } from './press';
import { nameInside } from './words';

/** The button that flies to the black hole of the galaxy the camera is in. Shown by the class "on". */
export class HeartButton {
  private readonly name = document.createElement('span');
  private galaxy?: Place;
  private readonly long: HTMLElement;
  private readonly short: HTMLElement;

  constructor(private readonly element: HTMLElement, onClick: () => void) {
    const key = document.createElement('kbd');
    key.textContent = 'B';
    this.name.className = 'galaxy';
    const words = (className: string, text: string) => Object.assign(document.createElement('span'), { className, textContent: text });
    // The short words are for a narrow window.
    this.long = words('long', '');
    this.short = words('short', '');
    element.replaceChildren(this.name, this.long, this.short, key);
    onPress(element, onClick);
  }

  /** Call it every frame with the galaxy or cluster whose hole is offered, if any, and that hole. It touches the page only when that changes. */
  show(galaxy?: Place, hole?: Place): void {
    if (galaxy === this.galaxy) return;
    this.galaxy = galaxy;
    this.element.classList.toggle('on', !!galaxy);
    if (!galaxy) {
      this.element.blur();
      return; // the words stay while it fades out
    }
    this.name.textContent = galaxy.name;
    const what = hole?.doubted ? 'possible black hole' : 'black hole';
    this.long.textContent = `Fly to its ${what} `;
    this.short.textContent = hole?.doubted ? 'Black hole? ' : 'Black hole ';
    this.element.ariaLabel = `Fly to the ${what} of ${nameInside(galaxy)}`;
  }
}
