/** What each key does. Flying and looking are in flight/input.ts, and the list has its own keys. */
export const KEYS = {
  KeyF: 'flyOrStop', KeyB: 'blackHole', KeyX: 'light', KeyL: 'field', Escape: 'escape', KeyM: 'destinations', KeyP: 'performance', KeyG: 'quality', KeyH: 'help', KeyV: 'sound',
} as const;
export type KeyAction = (typeof KEYS)[keyof typeof KEYS];

type Key = Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'>;

export function keyAction({ code, repeat, ctrlKey, metaKey, altKey }: Key): KeyAction | undefined {
  if (repeat || ctrlKey || metaKey || altKey || !Object.hasOwn(KEYS, code)) return undefined;
  return KEYS[code as keyof typeof KEYS];
}

export function listenForKeys(actions: Record<KeyAction, () => void>): void {
  addEventListener('keydown', (event) => {
    const action = keyAction(event);
    if (!action) return;
    if (action === 'destinations') event.preventDefault(); // or an "m" is typed into the box that takes the keyboard
    actions[action]();
  });
}
