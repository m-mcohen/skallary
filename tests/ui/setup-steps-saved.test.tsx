// @vitest-environment jsdom
// tests/ui/setup-steps-saved.test.tsx -- each interview step opens with the saved answer shown.
// The walk-through sample (demo/build-sample-db.ts --walkthrough) writes the invented household's
// answers and nothing else, so the presenter only clicks Next; a real user who reopens a step from
// "Set this up" sees the current values the same way. The steps read a real server on a
// walk-through build in the temp folder, so the test covers the build, the routes and the screens.
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import HouseholdStep from "../../src/ui/setup/HouseholdStep";
import PayStep from "../../src/ui/setup/PayStep";
import TaxStep from "../../src/ui/setup/TaxStep";
import CharityStep from "../../src/ui/setup/CharityStep";
import HolidaysStep from "../../src/ui/holidays/HolidaysStep";
import { buildDemo } from "../../demo/household";

const savedLocal = process.env.LOCALAPPDATA;
const realFetch = globalThis.fetch;
let server: Server;
let url: string;
const demo = buildDemo();
const noop = () => {};

beforeAll(async () => {
  const dest = mkdtempSync(join(tmpdir(), "setup-steps-saved-"));
  const r = spawnSync(process.execPath, ["--import", "tsx", "demo/build-sample-db.ts", "--walkthrough", "--test-dir", dest], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  process.env.LOCALAPPDATA = dest;
  const { buildApp } = await import("../../server/app");
  await new Promise<void>((resolve) => {
    server = buildApp().listen(0, "127.0.0.1", () => {
      url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });
  // The screens fetch "/api/..."; send those to the server.
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => realFetch(`${url}${String(input)}`, init));
}, 60_000);

afterAll(() => {
  vi.unstubAllGlobals();
  server?.close();
  process.env.LOCALAPPDATA = savedLocal;
});
afterEach(cleanup);

const valueOf = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;

test("Household shows the saved answer when opened", async () => {
  render(<HouseholdStep onDone={noop} onSkip={noop} />);
  await waitFor(() => expect((screen.getByLabelText(/your name/i) as HTMLInputElement).value).toBe("Alex"), { timeout: 5000 });
  expect((screen.getByLabelText(/partner/i) as HTMLInputElement).value).toBe("Sam");
});

test("Pay shows the saved answer when opened", async () => {
  render(<PayStep onDone={noop} onSkip={noop} />);
  const yearly = demo.salary.current.kind === "gross" ? demo.salary.current.grossAnnualCents / 100 : 0;
  await waitFor(() => expect(valueOf("Yearly base salary, before tax").replace(/[,.]00$|,/g, "")).toBe(String(yearly)), { timeout: 5000 });
});

test("Tax shows the saved answer when opened", async () => {
  render(<TaxStep onDone={noop} onSkip={noop} />);
  await waitFor(() => expect(screen.getByRole("radio", { name: "Married filing jointly" }).getAttribute("aria-checked")).toBe("true"), { timeout: 5000 });
  expect(valueOf("Number of children")).toBe(String(demo.salary.children));
});

test("Tax in the walk-through with Partner off starts on Single, and the saved status is not changed", async () => {
  const features = await (await fetch("/api/settings/household-features")).json();
  await fetch("/api/settings/household-features", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...features, partner: false }) });
  const { configureHouseholdFeaturesStore } = await import("../../src/ui/lib/household-features-store");
  configureHouseholdFeaturesStore();
  try {
    render(<TaxStep onDone={noop} onSkip={noop} />);
    await waitFor(() => expect(screen.getByRole("radio", { name: "Single" }).getAttribute("aria-checked")).toBe("true"), { timeout: 5000 });
    expect(screen.getByRole("radio", { name: "Married filing jointly" }).getAttribute("aria-checked")).toBe("false");
    expect((await (await fetch("/api/settings/tax")).json()).filingStatus).toBe("mfj");
  } finally {
    await fetch("/api/settings/household-features", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(features) });
    configureHouseholdFeaturesStore();
  }
});

test("Charity shows the saved answer when opened", async () => {
  render(<CharityStep onDone={noop} onSkip={noop} />);
  await waitFor(() => expect(valueOf("The pot's name")).toBe(demo.pot.name), { timeout: 5000 });
  expect(screen.getByRole("switch", { name: "Keep a charity pot" }).getAttribute("aria-checked")).toBe("true");
  expect(valueOf("Percent of pay into the bank")).toBe(String(demo.pot.amount));
});

test("Holidays shows the saved answer when opened", async () => {
  render(<HolidaysStep onDone={noop} onSkip={noop} />);
  const sw = await screen.findByRole("switch", { name: "Use US national holidays" }, { timeout: 5000 });
  expect(sw.getAttribute("aria-checked")).toBe("true");
});
