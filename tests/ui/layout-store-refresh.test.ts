// @vitest-environment jsdom
// tests/ui/layout-store-refresh.test.ts -- a window coming back into view often fires focus and
// visibilitychange together; the saved choice is read once for both, not once each. Values invented.
import { expect, test, vi } from "vitest";
import { createLayoutStore } from "../../src/ui/lib/layout-store";

const settle = () => new Promise((r) => setTimeout(r, 0));

test("focus and visibility together read the saved choice once; a later return reads it again", async () => {
  let saved = { hidden: ["goals"] };
  const read = vi.fn(async () => saved);
  const store = createLayoutStore({ standard: { hidden: [] as string[] }, read, write: async (next) => next });
  const stop = store.subscribe(() => {});
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
  saved = { hidden: ["whatif"] };
  window.dispatchEvent(new Event("focus"));
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(read).toHaveBeenCalledTimes(2);
  expect(store.getSnapshot()).toEqual({ hidden: ["whatif"] });
  // Once that read has started, a new return asks again, so nothing saved meanwhile is missed.
  window.dispatchEvent(new Event("focus"));
  await settle();
  expect(read).toHaveBeenCalledTimes(3);
  stop();
});
