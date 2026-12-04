// @vitest-environment jsdom
// tests/ui/layout-store-races.test.ts -- the two races a saved layout store must not have, for the
// page layout store and the Dashboard layout store alike (both are built by src/ui/lib/layout-store.ts).
//
// 1. A window regains focus and starts reading the saved layout; the person edits before the read
//    returns. The edit must build on what the read brings back (the other window's change).
// 2. Saves overlap. An older answer, good or bad, must never replace a newer choice.
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { hidePage } from "../../src/domain/page-layout";
import { hideCard } from "../../src/domain/dashboard-layout";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

interface Deferred {
  resolve(r: Response): void;
}

function json(body: unknown, status = 200): Response {
  return { ok: status < 400, status, json: async () => body } as Response;
}

/** A pretend server. Reads and writes can be held back and released by the test. */
function pretendServer(start: unknown) {
  const s = {
    value: start,
    holdReads: false,
    holdWrites: false,
    reads: [] as Deferred[],
    writes: [] as { body: unknown; done: Deferred }[],
  };
  vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body));
      if (!s.holdWrites) {
        s.value = body;
        return Promise.resolve(json(body));
      }
      return new Promise<Response>((resolve) => s.writes.push({ body, done: { resolve } }));
    }
    if (!s.holdReads) return Promise.resolve(json(s.value));
    const snapshot = s.value;
    return new Promise<Response>((resolve) => s.reads.push({ resolve: () => resolve(json(snapshot)) }));
  }));
  return s;
}

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

interface Case {
  name: string;
  standard: unknown;
  load(): Promise<{ use(): any; save(c: any): Promise<void>; reset(): void }>;
  hide(layout: any, which: "first" | "second"): any;
  hiddenOf(layout: any): string[];
}

const cases: Case[] = [
  {
    name: "page layout store",
    standard: { hidden: [], order: {} },
    async load() {
      vi.resetModules();
      const m = await import("../../src/ui/lib/page-layout-store");
      m.configurePageLayoutStore();
      return { use: m.usePageLayout, save: m.savePageLayout, reset: m.configurePageLayoutStore };
    },
    hide: (l, which) => hidePage(l, which === "first" ? "goals" : "notes"),
    hiddenOf: (l) => l.hidden,
  },
  {
    name: "Dashboard layout store",
    standard: { hidden: [], shownAnyway: [], sections: [], cards: {} },
    async load() {
      vi.resetModules();
      const m = await import("../../src/ui/lib/dashboard-layout-store");
      m.configureDashboardLayoutStore();
      return { use: m.useDashboardLayout, save: m.saveDashboardLayout, reset: m.configureDashboardLayoutStore };
    },
    hide: (l, which) => hideCard(l, which === "first" ? "burn" : "income"),
    hiddenOf: (l) => l.hidden,
  },
];

describe.each(cases)("$name", (c) => {
  test("an edit made while the focus read is on its way builds on what that read brings back", async () => {
    const server = pretendServer(c.standard);
    const store = await c.load();
    const { result } = renderHook(() => store.use());
    await flush();
    // Another window hides the first item. This window regains focus: the read is held back.
    server.value = c.hide(c.standard, "first");
    server.holdReads = true;
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await flush();
    expect(server.reads).toHaveLength(1);
    // The person hides the second item before the read returns.
    let saved!: Promise<void>;
    act(() => {
      saved = store.save((current: unknown) => c.hide(current, "second"));
    });
    await act(async () => server.reads[0].resolve(json(null)));
    // The save reads the saved layout once more just before writing.
    await waitFor(() => expect(server.reads).toHaveLength(2));
    await act(async () => server.reads[1].resolve(json(null)));
    await act(async () => saved);
    const lastWrite = (fetch as unknown as { mock: { calls: [string, RequestInit?][] } }).mock.calls.filter(([, i]) => i?.method === "PUT").at(-1)!;
    expect(c.hiddenOf(JSON.parse(String(lastWrite[1]!.body))).sort()).toEqual(c.hiddenOf(server.value).sort());
    expect(c.hiddenOf(server.value)).toHaveLength(2);
    expect(c.hiddenOf(result.current)).toHaveLength(2);
  });

  test("a save reads the saved layout again just before writing, so another window's change is kept unnoticed", async () => {
    const server = pretendServer(c.standard);
    const store = await c.load();
    const { result } = renderHook(() => store.use());
    await flush();
    // Another window hides the first item. This window is never told (no focus event).
    server.value = c.hide(c.standard, "first");
    let saved!: Promise<void>;
    act(() => {
      saved = store.save((current: unknown) => c.hide(current, "second"));
    });
    await act(async () => saved);
    expect(c.hiddenOf(server.value)).toHaveLength(2);
    expect(c.hiddenOf(result.current)).toHaveLength(2);
  });

  test("an older save finishing last never replaces the newer choice", async () => {
    const server = pretendServer(c.standard);
    const store = await c.load();
    const { result } = renderHook(() => store.use());
    await flush();
    server.holdWrites = true;
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = store.save((cur: unknown) => c.hide(cur, "first"));
      second = store.save((cur: unknown) => c.hide(cur, "second"));
    });
    // Both choices are on screen at once.
    expect(c.hiddenOf(result.current)).toHaveLength(2);
    await waitFor(() => expect(server.writes).toHaveLength(1));
    // The first answer arrives. The second choice must still be showing.
    await act(async () => {
      server.value = server.writes[0].body;
      server.writes[0].done.resolve(json(server.writes[0].body));
    });
    await flush();
    expect(c.hiddenOf(result.current)).toHaveLength(2);
    await waitFor(() => expect(server.writes).toHaveLength(2));
    await act(async () => {
      server.value = server.writes[1].body;
      server.writes[1].done.resolve(json(server.writes[1].body));
    });
    await act(async () => Promise.all([first, second]));
    expect(c.hiddenOf(result.current)).toHaveLength(2);
    expect(c.hiddenOf(server.value)).toHaveLength(2);
  });

  test("an older save that fails does not put an old layout over a newer choice", async () => {
    const server = pretendServer(c.standard);
    const store = await c.load();
    const { result } = renderHook(() => store.use());
    await flush();
    server.holdWrites = true;
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = store.save((cur: unknown) => c.hide(cur, "first"));
      second = store.save((cur: unknown) => c.hide(cur, "second"));
    });
    first.catch(() => undefined);
    await waitFor(() => expect(server.writes).toHaveLength(1));
    await act(async () => server.writes[0].done.resolve(json({}, 500)));
    await flush();
    // The second choice is still on screen while its own save is on its way.
    expect(c.hiddenOf(result.current)).toContain(c.hiddenOf(c.hide(c.standard, "second"))[0]);
    await waitFor(() => expect(server.writes).toHaveLength(2));
    await act(async () => {
      server.value = server.writes[1].body;
      server.writes[1].done.resolve(json(server.writes[1].body));
    });
    await expect(first).rejects.toThrow();
    await act(async () => second);
    // The first choice failed, so only the second is kept.
    expect(c.hiddenOf(result.current)).toEqual(c.hiddenOf(c.hide(c.standard, "second")));
    expect(c.hiddenOf(server.value)).toEqual(c.hiddenOf(c.hide(c.standard, "second")));
  });
});
