/** Tells clicks, drags and the held right button apart. */
import type { Hand } from '../flight/input';

const DRAG = 5; // pixels before a press is a drag
const DOUBLE_TIME = 400; // milliseconds between the clicks of a double click
const DOUBLE_REACH = 10; // pixels between them

/** What is read of a pointer event. buttons: 1 is the primary one, 2 the right one. */
export type Sample = Pick<PointerEvent, 'buttons' | 'clientX' | 'clientY' | 'movementX' | 'movementY' | 'timeStamp'>;
export type Click = 'click' | 'double';

export class Gestures implements Hand {
  /** The right button is held: fly forward. */
  forward = false;
  /** The primary button's press. Its movement is held back until it is a drag. */
  private press?: { readonly x: number; readonly y: number; dragged: boolean; held: [number, number] };
  private clicked?: { readonly x: number; readonly y: number; readonly time: number };
  private buttons = 0;
  private moved: [number, number] = [0, 0];

  get pressed(): boolean { return this.forward || !!this.press; }

  /** The first button went down. */
  down(sample: Sample): void {
    this.release();
    this.buttons = 0;
    this.update(sample);
  }

  /** The pointer moved or a button changed while one was held. */
  update({ buttons, clientX: x, clientY: y, movementX, movementY, timeStamp: time }: Sample): Click | undefined {
    const went = buttons & ~this.buttons, gone = this.buttons & ~buttons;
    this.buttons = buttons;
    if (went & 1) this.press = { x, y, dragged: false, held: [0, 0] };
    if (went & 2) {
      this.forward = true;
      this.clicked = undefined;
    }
    if (gone & 2) this.forward = false;
    const { press } = this;
    if (press && !press.dragged) {
      press.held = [press.held[0] + movementX, press.held[1] + movementY];
      // With the right button too it is no click.
      if (this.forward || Math.hypot(x - press.x, y - press.y) > DRAG) {
        press.dragged = true;
        this.clicked = undefined;
        this.look(...press.held);
      }
    } else if (press || (this.forward && !(went & 2))) this.look(movementX, movementY);
    if (!(gone & 1) || !press) return undefined;
    this.press = undefined;
    if (press.dragged) return undefined;
    const last = this.clicked;
    const double = !!last && time - last.time <= DOUBLE_TIME && Math.hypot(x - last.x, y - last.y) <= DOUBLE_REACH;
    this.clicked = double ? undefined : { x, y, time };
    return double ? 'double' : 'click';
  }

  /** The press was taken away: neither a click nor anything held, and the next click is a first one. */
  cancel(): void {
    this.release();
    this.clicked = undefined;
  }

  /** The element no longer has the pointer, as after every release too. */
  lost(): void { if (this.pressed) this.cancel(); }

  /** Pixels to look round by since last asked. */
  take(): [number, number] {
    const moved = this.moved;
    this.moved = [0, 0];
    return moved;
  }

  private release(): void {
    this.press = undefined;
    this.forward = false;
  }

  private look(x: number, y: number): void { this.moved = [this.moved[0] + x, this.moved[1] + y]; }
}

/** Feeds an element's pointer events to the gestures. buttons says which count. */
export function listenToPointer(
  element: HTMLElement, gestures: Gestures, done: (click: Click, x: number, y: number) => void = () => {},
  buttons: (held: number) => number = (held) => held,
): void {
  const sample = (event: PointerEvent): Sample => ({
    buttons: buttons(event.buttons), clientX: event.clientX, clientY: event.clientY,
    movementX: event.movementX, movementY: event.movementY, timeStamp: event.timeStamp,
  });
  const update = (event: PointerEvent) => {
    if (!element.hasPointerCapture(event.pointerId)) return;
    const click = gestures.update(sample(event));
    if (click) done(click, event.clientX, event.clientY);
  };
  element.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return;
    element.setPointerCapture(event.pointerId);
    gestures.down(sample(event));
  });
  element.addEventListener('pointermove', update);
  element.addEventListener('pointerup', update);
  element.addEventListener('pointercancel', () => gestures.cancel());
  element.addEventListener('lostpointercapture', () => gestures.lost());
  element.addEventListener('contextmenu', (event) => event.preventDefault());
  addEventListener('blur', () => gestures.cancel());
}
