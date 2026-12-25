import type { Place } from '../world/types';
import { onPress } from './press';
import { nameInside } from './words';

/** The button that flies to the black hole of the galaxy the camera is in. Shown by the class "on". */
export class HeartButton {
  private readonly name = document.createElement('span');
  private galaxy?: Place;

  constructor(private readonly element: HTMLElement, onClick: () => void) {
    const key = document.createElement('kbd');
    key.textContent = 'B';
    this.name.className = 'galaxy';
    const words = (className: string, text: string) => Object.assign(document.createElement('span'), { className, textContent: text });
    // The short words are for a narrow window.
    element.replaceChildren(this.name, words('long', 'Fly to its black hole '), words('short', 'Black hole '), key);
    onPress(element, onClick);
  }

  /** Call it every frame with the galaxy whose hole is offered, if any. It touches the page only when that changes. */
  show(galaxy?: Place): void {
    if (galaxy === this.galaxy) return;
    this.galaxy = galaxy;
    this.element.classList.toggle('on', !!galaxy);
    if (!galaxy) {
      this.element.blur();
      return; // the words stay while it fades out
    }
    this.name.textContent = galaxy.name;
    this.element.ariaLabel = `Fly to the black hole of ${nameInside(galaxy)}`;
  }
}
