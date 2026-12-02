// @vitest-environment jsdom
// tests/ui/heartbeat.test.ts
// An open page tells the server it is still open (src/ui/lib/heartbeat.ts), so the server's
// idle stop (server/idleStop.ts) leaves it running.
import { afterEach, expect, test, vi } from "vitest";
import { HEARTBEAT_MS, startHeartbeat } from "../../src/ui/lib/heartbeat";

afterEach(() => {
  vi.useRealTimers();
});

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

test("asks the server every half minute, hidden or shown, until stopped", () => {
  vi.useFakeTimers();
  const fetchFn = vi.fn(async () => new Response(null, { status: 200 }));
  const stop = startHeartbeat(fetchFn as unknown as typeof fetch);
  // Once as it starts, then every half minute.
  expect(fetchFn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(2 * HEARTBEAT_MS);
  expect(fetchFn).toHaveBeenCalledTimes(3);
  expect(fetchFn).toHaveBeenLastCalledWith("/api/health", { cache: "no-store" });
  setVisibility("hidden");
  vi.advanceTimersByTime(2 * HEARTBEAT_MS);
  expect(fetchFn).toHaveBeenCalledTimes(5);
  // Coming back to the window asks at once.
  setVisibility("visible");
  expect(fetchFn).toHaveBeenCalledTimes(6);
  stop();
  vi.advanceTimersByTime(4 * HEARTBEAT_MS);
  setVisibility("visible");
  expect(fetchFn).toHaveBeenCalledTimes(6);
});

test("a failed ask is ignored, and the next one still goes", async () => {
  vi.useFakeTimers();
  const fetchFn = vi.fn(async () => {
    throw new Error("server gone");
  });
  const stop = startHeartbeat(fetchFn as unknown as typeof fetch);
  vi.advanceTimersByTime(2 * HEARTBEAT_MS);
  await Promise.resolve();
  expect(fetchFn).toHaveBeenCalledTimes(3);
  stop();
});
