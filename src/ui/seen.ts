const KEY = 'space-voyage-seen';

/** What the player has seen or done, by short names. Storage can be blocked, full or hold nonsense: then this visit alone counts. */
export class Seen {
  private readonly names = new Set<string>();

  constructor(private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
    try {
      const saved: unknown = JSON.parse(storage().getItem(KEY) ?? '[]');
      if (Array.isArray(saved)) for (const name of saved) if (typeof name === 'string') this.names.add(name);
    } catch { /* nothing is remembered */ }
  }

  has(name: string): boolean { return this.names.has(name); }

  add(name: string): void {
    if (this.names.has(name)) return;
    this.names.add(name);
    try { this.storage().setItem(KEY, JSON.stringify([...this.names])); } catch { /* it just is not remembered */ }
  }
}
