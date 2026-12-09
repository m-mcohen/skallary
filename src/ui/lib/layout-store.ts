// src/ui/lib/layout-store.ts
//
// One small external store for a saved household choice (the page layout, the Dashboard layout),
// in the style of guide-visibility.ts: every screen that shows the choice reads the same value,
// and they sit in different branches of the tree, so it is a store rather than props.
//
// Two races this store closes, and why it is one shared helper instead of two copies:
//
// 1. Two app windows. A window that saves leaves the other holding the old layout, so a window
//    reads the saved layout again when it regains focus, and every save reads the saved layout
//    again just before it writes. A save is given as a change to make (a function), not as a
//    finished layout, and the change is laid on what that read brought back: whatever another
//    window saved and this change does not touch is kept. A small gap remains between that read
//    and the write; for one household's own app that is accepted.
// 2. Saves that overlap. They go one at a time, in the order they were made, and what is shown
//    is the newest choice until every save has finished, so an older answer, good or bad, can
//    never replace a newer choice.
import { useSyncExternalStore } from "react";

export type LayoutChange<T> = T | ((current: T) => T | string);

export interface LayoutStore<T> {
  use(): T;
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
  /** Read the saved layout again (a window regained focus; or a test). */
  refresh(): void;
  /**
   * Save a change. Every open screen updates at once. A change given as a function is worked out
   * again, when its turn comes, on the layout read from the server just before writing. A finished
   * layout (not a function) replaces whatever is saved: use one only for an explicit reset. A
   * failed read or save puts the saved layout back and
   * rethrows; a change that answers with text (a refusal) throws that text and saves nothing.
   */
  save(change: LayoutChange<T>): Promise<void>;
  /** Tests: forget everything read so each test starts clean. */
  reset(): void;
}

export function createLayoutStore<T>(options: {
  standard: T;
  read: () => Promise<T>;
  write: (next: T) => Promise<T>;
}): LayoutStore<T> {
  const { standard, read, write } = options;
  // null: not yet read. Reads as the standard layout meanwhile, so nothing flashes.
  let confirmed: T | null = null;
  let shown: T | null = null;
  let pendingSaves = 0;
  let hydrated = false;
  // A read asked for and not yet finished: focus and visibility often fire together, or one fires
  // while the other's read is on its way, and one read answers both.
  let refreshWaiting = false;
  let line: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) listener();
  };
  const same = (a: T | null, b: T | null) => JSON.stringify(a) === JSON.stringify(b);
  const apply = (change: LayoutChange<T>, from: T): T | string =>
    typeof change === "function" ? (change as (c: T) => T | string)(from) : change;

  /** One job at a time, in the order asked, whatever happened to the one before. */
  function enqueue<R>(job: () => Promise<R>): Promise<R> {
    const run = line.then(job);
    line = run.catch(() => undefined);
    return run;
  }

  function refresh(): void {
    if (refreshWaiting) return;
    refreshWaiting = true;
    void enqueue(async () => {
      let next: T;
      try {
        next = await read();
      } catch {
        return; // Server unreachable (headless build, offline): keep what we have.
      } finally {
        refreshWaiting = false;
      }
      confirmed = next;
      // While saves are on their way, the newest choice stays on screen; the last save ends on the saved value.
      if (pendingSaves === 0 && !same(shown, next)) {
        shown = next;
        notify();
      }
    });
  }

  function save(change: LayoutChange<T>): Promise<void> {
    const worked = apply(change, shown ?? standard);
    if (typeof worked === "string") return Promise.reject(new Error(worked));
    pendingSaves++;
    shown = worked;
    notify();
    return enqueue(async () => {
      try {
        // Built again on the layout saved right now, read just before writing. Another window may have
        // saved since this one last read, without this window noticing.
        confirmed = await read();
        const next = apply(change, confirmed);
        if (typeof next === "string") throw new Error(next);
        // Use what the server kept (it may have repaired the value).
        confirmed = await write(next);
      } catch (e) {
        pendingSaves--;
        if (pendingSaves === 0) shown = confirmed;
        notify();
        throw e;
      }
      pendingSaves--;
      if (pendingSaves === 0) shown = confirmed;
      notify();
    });
  }

  function onFocus(): void {
    refresh();
  }
  // A tab brought back into view may never get a focus event (an embedded browser, another tab).
  function onVisible(): void {
    if (document.visibilityState === "visible") refresh();
  }

  function subscribe(listener: () => void): () => void {
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onVisible);
    }
    listeners.add(listener);
    if (!hydrated) {
      hydrated = true;
      refresh();
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && typeof window !== "undefined") {
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onVisible);
      }
    };
  }

  const getSnapshot = () => shown ?? standard;

  return {
    use: () => useSyncExternalStore(subscribe, getSnapshot),
    getSnapshot,
    subscribe,
    refresh,
    save,
    reset() {
      confirmed = null;
      shown = null;
      pendingSaves = 0;
      hydrated = false;
      refreshWaiting = false;
      line = Promise.resolve();
    },
  };
}
