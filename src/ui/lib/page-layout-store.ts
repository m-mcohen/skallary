// src/ui/lib/page-layout-store.ts
//
// The saved page layout, app-wide: the sidebar, the Help list and Settings, Pages and layout all
// read it, and they sit in different branches of the tree, so it is the same tiny external store
// guide-visibility.ts uses rather than props through AppShell.
//
// Two app windows can be open at once. A window that saves a layout leaves the other holding the
// old one, so each window reads the saved layout again when it regains focus. Without that, the
// second window would edit (and save over) a stale layout.
import { useSyncExternalStore } from "react";
import { STANDARD_PAGE_LAYOUT, type PageLayout } from "../../domain/page-layout";
import { getPageLayoutUI, setPageLayoutUI } from "./db-layout";

// null: not yet read. Reads as the standard layout meanwhile, so nothing flashes.
let state: PageLayout | null = null;
let hydrating = false;
// Bumped by every write. A slow read that lands after a save must not put the old layout back.
let version = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function sameLayout(a: PageLayout | null, b: PageLayout): boolean {
  return a !== null && JSON.stringify(a) === JSON.stringify(b);
}

async function read(): Promise<void> {
  const startedAtVersion = version;
  let next: PageLayout;
  try {
    next = await getPageLayoutUI();
  } catch {
    // Server unreachable (headless build, offline): keep what we have.
    return;
  }
  if (version !== startedAtVersion || sameLayout(state, next)) return;
  state = next;
  notify();
}

function hydrate(): void {
  if (hydrating || state !== null) return;
  hydrating = true;
  void read().finally(() => {
    hydrating = false;
  });
}

/** Read the saved layout again (a window regained focus; or a test). */
export function refreshPageLayout(): void {
  void read();
}

function onFocus(): void {
  refreshPageLayout();
}

export function getPageLayoutSnapshot(): PageLayout {
  return state ?? STANDARD_PAGE_LAYOUT;
}

export function subscribePageLayout(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== "undefined") window.addEventListener("focus", onFocus);
  listeners.add(listener);
  hydrate();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("focus", onFocus);
  };
}

export function usePageLayout(): PageLayout {
  return useSyncExternalStore(subscribePageLayout, getPageLayoutSnapshot);
}

/** Save a layout. Optimistic: every open screen updates at once; a failed save puts the old one back and rethrows. */
export async function savePageLayout(next: PageLayout): Promise<void> {
  const previous = state;
  state = next;
  version++;
  notify();
  try {
    const saved = await setPageLayoutUI(next);
    // Use what the server kept (it may have repaired the value).
    version++;
    state = saved;
    notify();
  } catch (e) {
    state = previous;
    version++;
    notify();
    throw e;
  }
}

/** Tests: forget the read value so each test starts clean (mirrors configureGuideLinesStore). */
export function configurePageLayoutStore(): void {
  state = null;
  hydrating = false;
  version = 0;
}
