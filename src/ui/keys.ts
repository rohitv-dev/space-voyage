/** What each key does. Flying and looking are in flight/input.ts, and the list has its own keys. */
export const KEYS = {
  KeyF: 'flyOrStop', KeyB: 'blackHole', KeyX: 'light', KeyL: 'field', Escape: 'escape', KeyM: 'destinations', KeyP: 'performance', KeyG: 'quality', KeyH: 'help', KeyV: 'sound',
} as const;
/**
 * Keys known by what they type, not where they are, so that - and + are the keys that say so on every layout. = is
 * the + key without Shift, and _ the - key with it.
 */
const TYPED = { '-': 'lightSlower', _: 'lightSlower', '+': 'lightFaster', '=': 'lightFaster' } as const;
export type KeyAction = (typeof KEYS)[keyof typeof KEYS] | (typeof TYPED)[keyof typeof TYPED];

type Key = Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'> & { readonly key?: string };

export function keyAction({ code, key = '', repeat, ctrlKey, metaKey, altKey }: Key): KeyAction | undefined {
  if (repeat || ctrlKey || metaKey || altKey) return undefined;
  if (Object.hasOwn(KEYS, code)) return KEYS[code as keyof typeof KEYS];
  return Object.hasOwn(TYPED, key) ? TYPED[key as keyof typeof TYPED] : undefined;
}

export function listenForKeys(actions: Record<KeyAction, () => void>): void {
  addEventListener('keydown', (event) => {
    const action = keyAction(event);
    if (!action) return;
    if (action === 'destinations') event.preventDefault(); // or an "m" is typed into the box that takes the keyboard
    actions[action]();
  });
}
