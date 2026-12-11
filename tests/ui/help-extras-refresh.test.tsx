// @vitest-environment jsdom
// tests/ui/help-extras-refresh.test.tsx -- an extra switched with skl while a page is open shows in
// Help the next time an article opens, or when the tab comes back into view. Stub server; values invented.
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import { helpByKey } from "../../src/help";
import { configureHouseholdFeaturesStore, useHouseholdFeatures } from "../../src/ui/lib/household-features-store";
import HelpArticle from "../../src/ui/help/HelpArticle";

let saved = { ...ON };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); configureHouseholdFeaturesStore(); });
function serve() {
  saved = { ...ON };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/household-features") ? Response.json(saved) : new Response(null, { status: 404 })));
  configureHouseholdFeaturesStore();
}
const NOTE = /^Partner is switched off/;

test("opening a help article reads the extras again", async () => {
  serve();
  const article = helpByKey("settings.household")!;
  const first = render(<HelpArticle screen={article} />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(NOTE)).toBeNull();
  first.unmount();
  saved = { ...ON, partner: false }; // skl features off Partner, in another window
  render(<HelpArticle screen={article} />);
  expect(await screen.findByText(NOTE)).toBeVisible();
});

test("a tab coming back into view reads the extras again", async () => {
  serve();
  function Partner() { return <p>{useHouseholdFeatures().partner ? "Partner on" : "Partner off"}</p>; }
  render(<Partner />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.getByText("Partner on")).toBeVisible();
  saved = { ...ON, partner: false };
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(await screen.findByText("Partner off")).toBeVisible();
});
