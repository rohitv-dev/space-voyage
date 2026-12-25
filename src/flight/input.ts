import type { FlightInput } from './flight';

export const LOOK = 0.0025; // radians per pixel dragged
const ROLL = 0.9; // radians per second
const ARROWS = 1; // radians per second, looking round by the arrow keys

/** What the player asks for. byArrows: an arrow key is turning the view. */
export type HandInput = FlightInput & { readonly byArrows: boolean };

/** A mouse or button that flies forward while held, and looks round by the pixels it was moved. */
export interface Hand {
  readonly forward: boolean;
  take(): readonly [number, number];
}

/** Listens to the keyboard, and reads the hands. Call the result once per frame. */
export function flightInput(hands: readonly Hand[]): (seconds: number) => HandInput {
  const held = new Set<string>();
  addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // On a button, a box or a fold, Space is theirs.
    if (event.code === 'Space' && (event.target as Element).closest?.('button, input, summary')) return;
    // In a box, and in the help, which scrolls, the arrows are theirs. The list of places keeps all its keys to itself.
    const arrow = event.code.startsWith('Arrow');
    if (arrow && (event.target as Element).closest?.('input, textarea, select, #help')) return;
    held.add(event.code);
    if (event.code === 'Space' || arrow) event.preventDefault();
  });
  addEventListener('keyup', (event) => held.delete(event.code));
  addEventListener('blur', () => held.clear());

  const axis = (positive: string, negative: string) => Number(held.has(positive)) - Number(held.has(negative));
  return (seconds) => {
    let yaw = 0, pitch = 0;
    for (const hand of hands) {
      const [x, y] = hand.take();
      yaw += x * LOOK;
      pitch -= y * LOOK;
    }
    const right = axis('ArrowRight', 'ArrowLeft'), up = axis('ArrowUp', 'ArrowDown');
    yaw += right * ARROWS * seconds;
    pitch += up * ARROWS * seconds;
    const forward = Number(hands.some((hand) => hand.forward));
    const input: HandInput = {
      move: [axis('KeyD', 'KeyA'), axis('Space', 'KeyC'), Math.min(1, axis('KeyW', 'KeyS') + forward)],
      turn: [yaw, pitch, axis('KeyE', 'KeyQ') * ROLL * seconds],
      boost: held.has('ShiftLeft') || held.has('ShiftRight'),
      byArrows: !!(right || up),
    };
    return input;
  };
}
