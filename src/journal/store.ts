import { join, readEntry } from './entries';
import type { Entry } from './types';

/** Where the entries are kept between visits. */
export interface Store {
  load(): Promise<Entry[]>;
  keep(entries: readonly Entry[]): Promise<void>;
}

const DATABASE = 'space-voyage-journal', ENTRIES = 'entries';
/** Milliseconds: a browser that has not answered by then may never. */
const PATIENCE = 5000;

/** A record with a damaged picture is read without it, rather than lost. */
const readKept = (value: unknown): Entry | undefined =>
  readEntry(value) ?? (typeof value === 'object' && value ? readEntry({ ...value, picture: undefined }) : undefined);

/** Keeps them in the browser's database. Every failure rejects, and the next call tries again. */
export function openStore(factory: () => IDBFactory = () => indexedDB): Store {
  let opened: Promise<IDBDatabase> | undefined;

  function open(): Promise<IDBDatabase> {
    if (opened) return opened;
    const opening: Promise<IDBDatabase> = new Promise((resolve, reject) => {
      let over = false;
      const fail = (error: unknown) => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        reject(error);
      };
      const timer = setTimeout(() => fail(new Error('The journal did not open')), PATIENCE);
      try {
        const request = factory().open(DATABASE, 1);
        request.onupgradeneeded = () => { request.result.createObjectStore(ENTRIES, { keyPath: 'page' }); };
        request.onerror = () => fail(request.error);
        request.onblocked = () => fail(new Error('The journal is blocked'));
        request.onsuccess = () => {
          const database = request.result;
          // Too late: nobody is waiting for it any more.
          if (over) return database.close();
          over = true;
          clearTimeout(timer);
          database.onversionchange = () => { database.close(); forget(); };
          database.onclose = forget;
          resolve(database);
        };
      } catch (error) { fail(error); }
    });
    const forget = () => { if (opened === opening) opened = undefined; };
    opened = opening;
    opening.catch(forget);
    return opening;
  }

  /** One transaction. Gives what work gives, once the transaction is complete. */
  async function within<T>(mode: IDBTransactionMode, work: (entries: IDBObjectStore) => () => T): Promise<T> {
    const database = await open();
    return new Promise<T>((resolve, reject) => {
      let transaction: IDBTransaction | undefined;
      const fail = (error: unknown) => {
        clearTimeout(timer);
        reject(error);
        try { transaction?.abort(); } catch { /* it is over already */ }
      };
      const timer = setTimeout(() => fail(new Error('The journal did not answer')), PATIENCE);
      try {
        transaction = database.transaction(ENTRIES, mode);
        const done = transaction, result = work(done.objectStore(ENTRIES));
        done.oncomplete = () => { clearTimeout(timer); resolve(result()); };
        done.onerror = done.onabort = () => fail(done.error ?? new Error('The journal was not written'));
      } catch (error) {
        // The connection may be of no more use.
        opened = undefined;
        database.close();
        fail(error);
      }
    });
  }

  return {
    load: () => within('readonly', (store) => {
      const request = store.getAll();
      // A damaged record is left where it is.
      return () => (request.result as unknown[]).map(readKept).filter((entry) => !!entry);
    }),
    async keep(entries) {
      const pages = new Map<string, Entry>();
      for (const entry of entries) pages.set(entry.page, join(pages.get(entry.page), entry));
      await within('readwrite', (store) => {
        // What is there is read in the same transaction, so that another tab's earlier visit is not lost.
        for (const entry of pages.values()) {
          const request = store.get(entry.page);
          request.onsuccess = () => {
            const kept = readKept(request.result), joined = join(kept, entry);
            // Nothing new is not written again: a full storage would refuse even that.
            if (joined !== kept) store.put(joined);
          };
        }
        return () => undefined;
      });
    },
  };
}
