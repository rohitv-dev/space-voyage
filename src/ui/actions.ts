/** Makes every action do nothing while the game cannot take it, so that keys, mouse and buttons need not ask. */
export function guarded<T extends Record<keyof T, () => void>>(ready: () => boolean, actions: T): T {
  const entries = Object.entries(actions) as [string, () => void][];
  return Object.fromEntries(entries.map(([name, run]) => [name, () => { if (ready()) run(); }])) as T;
}
