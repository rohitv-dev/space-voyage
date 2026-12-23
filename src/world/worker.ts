/** Milliseconds a worker may take over one answer. */
export const WAIT = 10000;
/** Failures one after another before giving up. */
export const TRIES = 3;

/** What is used of a Worker, so that tests can stand in for one. */
export interface Thread {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
}

interface Waiting<T> { resolve(made: T): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }

/**
 * Asks a worker, which answers { ticket, made }. One that fails or falls silent is ended, everything waiting for it is
 * rejected, and the next question goes to a new one. hello: what every new worker is told first.
 */
export function askable<T>(spawn: () => Thread, hello?: unknown) {
  const waiting = new Map<number, Waiting<T>>();
  let worker: Thread | undefined, ticket = 0;

  const drop = (reason: string) => {
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      worker = undefined;
    }
    for (const { reject, timer } of waiting.values()) { clearTimeout(timer); reject(new Error(reason)); }
    waiting.clear();
  };

  const start = () => {
    const made = spawn();
    // A dropped worker may still have something on the way.
    made.onmessage = ({ data }) => {
      const one = made === worker ? waiting.get(data.ticket) : undefined;
      if (!one) return;
      clearTimeout(one.timer);
      waiting.delete(data.ticket);
      one.resolve(data.made);
    };
    made.onerror = (event) => {
      event.preventDefault?.(); // it is dealt with here
      if (made === worker) drop(`The worker failed: ${event.message}`);
    };
    made.onmessageerror = () => { if (made === worker) drop('The answer could not be read'); };
    worker = made;
    if (hello !== undefined) made.postMessage(hello);
    return made;
  };

  // Started early, so that it is ready for the first question, which tries again if this fails.
  try { start(); } catch { drop('The worker could not be started'); }

  return {
    ask: (question: object): Promise<T> => new Promise((resolve, reject) => {
      const mine = ++ticket;
      waiting.set(mine, { resolve, reject, timer: setTimeout(() => drop('The worker did not answer'), WAIT) });
      try { (worker ?? start()).postMessage({ ...question, ticket: mine }); } catch (error) { drop(String(error)); }
    }),
    end: () => drop('The worker is no longer needed'),
  };
}
