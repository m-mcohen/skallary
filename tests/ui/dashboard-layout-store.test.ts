// @vitest-environment jsdom
// tests/ui/dashboard-layout-store.test.ts -- the store behind the sidebar's page layout.
import { afterEach, expect, test, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { DashboardLayout } from "../../src/domain/dashboard-layout";

afterEach(() => {
  vi.unstubAllGlobals();
});

function answer(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response;
}

async function freshStore() {
  vi.resetModules();
  const store = await import("../../src/ui/lib/dashboard-layout-store");
  store.configureDashboardLayoutStore();
  return store;
}

test("the store rereads the saved layout when the window regains focus", async () => {
  let saved: DashboardLayout = { hidden: [], shownAnyway: [], sections: [], cards: {} };
  vi.stubGlobal("fetch", vi.fn(async () => answer(saved)));
  const { useDashboardLayout } = await freshStore();
  const { result } = renderHook(() => useDashboardLayout());
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(result.current.hidden).toEqual([]);
  saved = { hidden: ["burn"], shownAnyway: [], sections: [], cards: {} };
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(() => expect(result.current.hidden).toEqual(["burn"]));
});

test("a failed save puts the old layout back and rethrows", async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "PUT" ? answer({}, 500) : answer({ hidden: ["burn"], shownAnyway: [], sections: [], cards: {} })));
  const { useDashboardLayout, saveDashboardLayout } = await freshStore();
  const { result } = renderHook(() => useDashboardLayout());
  await waitFor(() => expect(result.current.hidden).toEqual(["burn"]));
  await expect(act(async () => saveDashboardLayout({ hidden: ["goals"], shownAnyway: [], sections: [], cards: {} }))).rejects.toThrow();
  expect(result.current.hidden).toEqual(["burn"]);
});

test("a good save shows at once and is what the server kept", async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "PUT" ? answer(JSON.parse(String(init.body))) : answer({ hidden: [], shownAnyway: [], sections: [], cards: {} })));
  const { useDashboardLayout, saveDashboardLayout } = await freshStore();
  const { result } = renderHook(() => useDashboardLayout());
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  await act(async () => saveDashboardLayout({ hidden: ["goals"], shownAnyway: [], sections: [], cards: {} }));
  expect(result.current.hidden).toEqual(["goals"]);
});
