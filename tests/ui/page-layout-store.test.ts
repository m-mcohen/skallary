// @vitest-environment jsdom
// tests/ui/page-layout-store.test.ts -- the store behind the sidebar's page layout.
import { afterEach, expect, test, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PageLayout } from "../../src/domain/page-layout";

afterEach(() => {
  vi.unstubAllGlobals();
});

function answer(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as Response;
}

async function freshStore() {
  vi.resetModules();
  const store = await import("../../src/ui/lib/page-layout-store");
  store.configurePageLayoutStore();
  return store;
}

test("the store rereads the saved layout when the window regains focus", async () => {
  let saved: PageLayout = { hidden: [], order: {} };
  vi.stubGlobal("fetch", vi.fn(async () => answer(saved)));
  const { usePageLayout } = await freshStore();
  const { result } = renderHook(() => usePageLayout());
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(result.current.hidden).toEqual([]);
  saved = { hidden: ["notes"], order: {} };
  act(() => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitFor(() => expect(result.current.hidden).toEqual(["notes"]));
});

test("a failed save puts the old layout back and rethrows", async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "PUT" ? answer({}, 500) : answer({ hidden: ["notes"], order: {} })));
  const { usePageLayout, savePageLayout } = await freshStore();
  const { result } = renderHook(() => usePageLayout());
  await waitFor(() => expect(result.current.hidden).toEqual(["notes"]));
  await expect(act(async () => savePageLayout({ hidden: ["goals"], order: {} }))).rejects.toThrow();
  expect(result.current.hidden).toEqual(["notes"]);
});

test("a good save shows at once and is what the server kept", async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "PUT" ? answer(JSON.parse(String(init.body))) : answer({ hidden: [], order: {} })));
  const { usePageLayout, savePageLayout } = await freshStore();
  const { result } = renderHook(() => usePageLayout());
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  await act(async () => savePageLayout({ hidden: ["goals"], order: {} }));
  expect(result.current.hidden).toEqual(["goals"]);
});
