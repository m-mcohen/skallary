// @vitest-environment jsdom
// tests/ui/CharityPotSettings.test.tsx -- the charity card saves the percent as whole basis points,
// and refuses a percent it cannot read instead of saving 0. Values invented.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import CharityPotSettings from "../../src/ui/CharityPotSettings";
import type { CharityPotSetting } from "../../src/domain/charity-pot";
import type { Db } from "../../src/ui/lib/db";
import { STANDARD_HOUSEHOLD_FEATURES } from "../../src/domain/household-features";
import { configureHouseholdFeaturesStore } from "../../src/ui/lib/household-features-store";

afterEach(cleanup);

const stored: CharityPotSetting = {
  on: true, name: "Giving", kind: "percent", fixedCents: null, fixedFrom: null,
  counts: { me: true, partner: true, joint: true }, rateBps: 500,
};

function layer() {
  return {
    loadDb: async () => ({}) as Db,
    getPot: async () => stored,
    setPot: vi.fn(async () => {}),
    getFloor: async () => 0,
    setFloor: vi.fn(async () => {}),
    getHousehold: async () => ({ youName: "Alex", partnerName: "Sam" }),
  };
}

test("a percent typed with a decimal saves as whole basis points", async () => {
  const l = layer();
  const r = render(<CharityPotSettings dataLayer={l} />);
  const box = (await r.findByLabelText("Percent of pay into the bank")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toBe("5"), { timeout: 5000 });
  fireEvent.change(box, { target: { value: "2.5" } });
  fireEvent.click(r.getByText("Save"));
  await waitFor(() => expect(l.setPot).toHaveBeenCalledWith({ ...stored, rateBps: 250 }), { timeout: 5000 });
});

// The presets and the name suggestions only fill in boxes a person can type; Save still saves.
async function opened() {
  const l = layer();
  const r = render(<CharityPotSettings dataLayer={l} />);
  const box = (await r.findByLabelText("Percent of pay into the bank")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toBe("5"), { timeout: 5000 });
  return { l, r };
}

test("choosing A tenth of pay fills the share and saves 10 percent", async () => {
  const { l, r } = await opened();
  fireEvent.click(r.getByRole("button", { name: "A tenth of pay" }));
  expect((r.getByLabelText("Percent of pay into the bank") as HTMLInputElement).value).toBe("10");
  fireEvent.click(r.getByText("Save"));
  await waitFor(() => expect(l.setPot).toHaveBeenCalledTimes(1), { timeout: 5000 });
  expect(l.setPot).toHaveBeenCalledWith(expect.objectContaining({ kind: "percent", rateBps: 1000 }));
});

test("a preset saves nothing by itself", async () => {
  const { l, r } = await opened();
  fireEvent.click(r.getByRole("button", { name: "A set amount a month" }));
  expect(r.getByRole("radio", { name: "A set amount each month" }).getAttribute("aria-checked")).toBe("true");
  expect(r.getByLabelText("Amount each month")).toBeTruthy();
  // A save runs after the data layer loads, so let anything started settle before checking.
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(l.setPot).not.toHaveBeenCalled();
  expect(l.setFloor).not.toHaveBeenCalled();
});

test("A set amount a year picks the yearly kind", async () => {
  const { r } = await opened();
  fireEvent.click(r.getByRole("button", { name: "A set amount a year" }));
  expect(r.getByRole("radio", { name: "A set amount each year" }).getAttribute("aria-checked")).toBe("true");
});

test("My own percent empties the share box", async () => {
  const { r } = await opened();
  fireEvent.click(r.getByRole("button", { name: "A tenth of pay" }));
  fireEvent.click(r.getByRole("button", { name: "My own percent" }));
  expect((r.getByLabelText("Percent of pay into the bank") as HTMLInputElement).value).toBe("");
  expect(r.getByRole("radio", { name: "A share of the pay that lands in the bank" }).getAttribute("aria-checked")).toBe("true");
});

test("a name suggestion fills the name", async () => {
  const { l, r } = await opened();
  fireEvent.click(r.getByRole("button", { name: "Tithe" }));
  expect((r.getByLabelText("The pot's name") as HTMLInputElement).value).toBe("Tithe");
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(l.setPot).not.toHaveBeenCalled();
});

test("a preset sends only fields a person can type", async () => {
  const { l, r } = await opened();
  fireEvent.click(r.getByRole("button", { name: "A tenth of pay" }));
  fireEvent.click(r.getByText("Save"));
  await waitFor(() => expect(l.setPot).toHaveBeenCalledTimes(1), { timeout: 5000 });
  const saved = (l.setPot.mock.calls as unknown as [Record<string, unknown>][])[0][0];
  expect(Object.keys(saved).sort()).toEqual(["counts", "fixedCents", "fixedFrom", "kind", "name", "on", "rateBps"]);
});

test("a percent sign in the percent box is caught before the data layer, no save", async () => {
  const l = layer();
  const r = render(<CharityPotSettings dataLayer={l} />);
  const box = (await r.findByLabelText("Percent of pay into the bank")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toBe("5"), { timeout: 5000 });
  fireEvent.change(box, { target: { value: "10%" } });
  fireEvent.click(r.getByText("Save"));
  await r.findByText("Type the share as a percent from 0 to 100, like 5 or 2.5.", undefined, { timeout: 5000 });
  expect(l.setPot).not.toHaveBeenCalled();
});

// Partner off (a household extra) hides the choice of whose accounts count but keeps the saved choice.
function stubFeatures(partner: boolean) {
  configureHouseholdFeaturesStore();
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    String(url).endsWith("/household-features") ? Response.json({ ...STANDARD_HOUSEHOLD_FEATURES, partner }) : new Response(null, { status: 204 })));
}

test("with Partner off the choice of whose accounts count is hidden and the saved choice is kept", async () => {
  stubFeatures(false);
  const { l, r } = await opened();
  await waitFor(() => expect(r.queryByRole("checkbox", { name: "Sam's own accounts" })).toBeNull(), { timeout: 5000 });
  expect(r.queryByText("Whose accounts count toward the pot")).toBeNull();
  expect(r.queryByRole("checkbox", { name: "Your own accounts" })).toBeNull();
  expect(r.queryByRole("checkbox", { name: "Shared accounts" })).toBeNull();
  fireEvent.click(r.getByText("Save"));
  await waitFor(() => expect(l.setPot).toHaveBeenCalledWith({ ...stored }), { timeout: 5000 });
  vi.unstubAllGlobals();
});

test("with Partner on the partner's own accounts are offered", async () => {
  stubFeatures(true);
  const { r } = await opened();
  await waitFor(() => expect(r.getByRole("checkbox", { name: "Sam's own accounts" })).toBeTruthy(), { timeout: 5000 });
  vi.unstubAllGlobals();
});

test("with Partner off a saved choice that is not the plain default says what counts, read-only, with where to change it", async () => {
  stubFeatures(false);
  const l = { ...layer(), getPot: async () => ({ ...stored, counts: { me: true, partner: false, joint: true } }) };
  const r = render(<CharityPotSettings dataLayer={l} />);
  const line = await r.findByText(/Accounts that count toward the pot, as saved/, undefined, { timeout: 5000 });
  expect(line.textContent).toBe("Accounts that count toward the pot, as saved: your own and shared accounts. To change this, turn Partner on in Settings, Pages and layout.");
  expect(r.getByRole("link", { name: "Settings, Pages and layout" }).getAttribute("href")).toBe("#/settings/layout");
  expect(r.queryByRole("checkbox", { name: "Your own accounts" })).toBeNull();
  vi.unstubAllGlobals();
});

test("with Partner off the plain default says nothing extra", async () => {
  stubFeatures(false);
  const { r } = await opened();
  await new Promise((done) => setTimeout(done, 50));
  expect(r.queryByText(/Accounts that count toward the pot, as saved/)).toBeNull();
  vi.unstubAllGlobals();
});

// Task 3.5, row 123.
test("copy row 123: the card says in one short line what the pot does", async () => {
  const { r } = await opened();
  expect(r.getByText("Money you set aside for charity. While it is on, the Charity budget line is raised to match.")).toBeTruthy();
  expect(r.queryByText(/the top bar shows what to put away/)).toBeNull();
});

const OPTIONAL_ACCOUNT = "An account is optional. Without one, the ledger compares what you owe with what you gave.";

test("with no account set aside for the pot, the card says an account is optional and Save still saves", async () => {
  const { l, r } = await opened();
  expect(r.getByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith(OPTIONAL_ACCOUNT))).toBeTruthy();
  expect(r.queryByText(/Pick the account you set the pot aside in/)).toBeNull();
  fireEvent.click(r.getByText("Save"));
  await waitFor(() => expect(l.setPot).toHaveBeenCalledWith(stored), { timeout: 5000 });
});

test("the HSA card shows beside the charity card, and not with health={false}", async () => {
  const health = {
    getState: async () => ({ pot: null, accountId: null, accountProblem: null, earlierAccountIds: [], limits: [] }),
    getAccounts: async () => [], getCategories: async () => ["Medical", "Dental"],
  };
  const r = render(<CharityPotSettings dataLayer={layer()} health={health} />);
  expect(await r.findByText("Health savings account (HSA)")).toBeTruthy();
  cleanup();
  const r2 = render(<CharityPotSettings dataLayer={layer()} health={false} />);
  await r2.findByText("Keep a charity pot");
  expect(r2.queryByText("Health savings account (HSA)")).toBeNull();
});
