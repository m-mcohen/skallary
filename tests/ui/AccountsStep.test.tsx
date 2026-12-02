// @vitest-environment jsdom
// tests/ui/AccountsStep.test.tsx -- the interview's "Your accounts" step says there is nothing
// here only when no accounts have arrived yet. Values invented.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import AccountsStep from "../../src/ui/setup/AccountsStep";

const NOTHING_YET = /With no banks linked yet there is nothing here/;
let accounts: unknown[];

const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });

beforeEach(() => {
  accounts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = String(input);
    if (url === "/api/accounts/manage" || url === "/api/accounts") return json(accounts);
    if (url.startsWith("/api/settings")) return json({});
    return json([]);
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const account = {
  id: "acct-1", name: "Maple Checking ...0101", type: "checking", balanceCents: 120000, currency: "USD",
  includeInSpend: true, owner: "me", archived: false, drawable: true, maaserPot: false, savingsDestination: null,
};

test("with no accounts yet, the step says there is nothing here", async () => {
  render(<AccountsStep onDone={() => {}} onSkip={() => {}} />);
  expect(await screen.findByText(NOTHING_YET)).toBeTruthy();
});

test("with accounts, the step does not say there is nothing here", async () => {
  accounts = [account];
  render(<AccountsStep onDone={() => {}} onSkip={() => {}} />);
  await screen.findByText("Maple Checking ...0101", { exact: false });
  expect(screen.queryByText(NOTHING_YET)).toBeNull();
  expect(screen.getByText(/Say whose each account is and what kind it is/)).toBeTruthy();
});
