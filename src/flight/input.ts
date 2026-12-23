import type { FlightInput } from './flight';

const LOOK = 0.0025; // radians per pixel dragged
const ROLL = 0.9; // radians per second

/** Listens to mouse and keyboard. Call the result once per frame. */
export function flightInput(element: HTMLElement): (seconds: number) => FlightInput {
  const held = new Set<string>();
  let yaw = 0, pitch = 0;
  addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    held.add(event.code);
    if (event.code === 'Space') event.preventDefault();
  });
  addEventListener('keyup', (event) => held.delete(event.code));
  addEventListener('blur', () => held.clear());
  element.addEventListener('pointerdown', (event) => element.setPointerCapture(event.pointerId));
  element.addEventListener('pointermove', (event) => {
    if (!element.hasPointerCapture(event.pointerId)) return;
    yaw += event.movementX * LOOK;
    pitch -= event.movementY * LOOK;
  });

  const axis = (positive: string, negative: string) => Number(held.has(positive)) - Number(held.has(negative));
  return (seconds) => {
    const input: FlightInput = {
      move: [axis('KeyD', 'KeyA'), axis('Space', 'KeyC'), axis('KeyW', 'KeyS')],
      turn: [yaw, pitch, axis('KeyE', 'KeyQ') * ROLL * seconds],
      boost: held.has('ShiftLeft') || held.has('ShiftRight'),
    };
    yaw = pitch = 0;
    return input;
  };
}
