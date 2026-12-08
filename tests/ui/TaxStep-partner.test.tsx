// @vitest-environment jsdom
// tests/ui/TaxStep-partner.test.tsx -- the tax step starts on Single for a household with Partner off
// and no saved status, and never changes a saved status. The server is a stub; values invented.
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
import { startingFilingStatus, type FilingStatus } from "../../src/domain/tax";
import { configureHouseholdFeaturesStore } from "../../src/ui/lib/household-features-store";
import TaxStep from "../../src/ui/setup/TaxStep";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); configureHouseholdFeaturesStore(); });

function serve(partner: boolean, filingStatus: FilingStatus | null) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/household-features")) return Response.json({ ...ON, partner });
    if (url.endsWith("/settings/tax")) return Response.json({ filingStatus, children: filingStatus ? 2 : null });
    return new Response(null, { status: 404 });
  }));
  configureHouseholdFeaturesStore();
}
const checked = (name: string) => screen.getByRole("radio", { name }).getAttribute("aria-checked") === "true";

test("the starting status: the saved one always; otherwise Single only while Partner is off", () => {
  expect(startingFilingStatus(null, false)).toBe("single");
  expect(startingFilingStatus(null, true)).toBeNull();
  expect(startingFilingStatus("mfj", false)).toBe("mfj");
  expect(startingFilingStatus("hoh", true)).toBe("hoh");
  // The walk-through sample's unanswered prefill: Single with Partner off, the prefill with Partner on.
  expect(startingFilingStatus("mfj", false, true)).toBe("single");
  expect(startingFilingStatus("mfj", true, true)).toBe("mfj");
});

test("Partner off and nothing saved: the step starts on Single", async () => {
  serve(false, null);
  render(<TaxStep onDone={() => {}} onSkip={() => {}} />);
  await waitFor(() => expect(checked("Single")).toBe(true));
  expect(checked("Married filing jointly")).toBe(false);
});

test("Partner on and nothing saved: no status is chosen for the user", async () => {
  serve(true, null);
  render(<TaxStep onDone={() => {}} onSkip={() => {}} />);
  await waitFor(() => expect(screen.getByRole("radio", { name: "Single" })).toBeInTheDocument());
  await new Promise((r) => setTimeout(r, 50));
  expect(["Single", "Married filing jointly", "Head of household"].some(checked)).toBe(false);
});

test("Partner off with Married filing jointly saved: the saved status stays", async () => {
  serve(false, "mfj");
  render(<TaxStep onDone={() => {}} onSkip={() => {}} />);
  await waitFor(() => expect(checked("Married filing jointly")).toBe(true));
  await new Promise((r) => setTimeout(r, 50));
  expect(checked("Single")).toBe(false);
});
