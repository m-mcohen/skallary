// @vitest-environment jsdom
// tests/ui/HealthPotSettings.test.tsx -- the HSA card: switching on asks first and saves the
// settings and the account in one call; the limit, the carried limit, earlier accounts and the
// categories offered. Values invented.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import HealthPotSettings, { type HealthPotDataLayer } from "../../src/ui/HealthPotSettings";
import type { HealthPotState } from "../../src/ui/lib/db-pots";
import type { Account } from "../../src/domain/types";
import { localDateIso } from "../../src/domain/period";

afterEach(cleanup);

const MONTH = localDateIso().slice(0, 7);
const YEAR = Number(localDateIso().slice(0, 4));
const acct = (id: string, name: string): Account => ({ id, name, type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" });
const OFF: HealthPotState = { pot: null, accountId: null, accountProblem: null, earlierAccountIds: [], limits: [] };
const ON: HealthPotState = { pot: { on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical", "Dental"] }, accountId: "hsa1", accountProblem: null, earlierAccountIds: [], limits: [] };

function layer(state: HealthPotState = OFF, over: Partial<HealthPotDataLayer> = {}) {
  const answer = async () => state;
  return {
    getState: vi.fn(answer),
    savePot: vi.fn(answer),
    setAccount: vi.fn(answer),
    forgetAccount: vi.fn(answer),
    setLimit: vi.fn(answer),
    getAccounts: async () => [acct("chk", "Toy Checking"), acct("hsa1", "Toy Health Savings"), acct("hsa0", "Toy Old Health")],
    getCategories: async () => ["Dental", "Groceries", "Medical"],
    ...over,
  };
}

async function switchOnWithAccount() {
  fireEvent.click(await screen.findByRole("switch", { name: "I have an HSA" }));
  const select = (await screen.findByLabelText("The HSA's account")) as HTMLSelectElement;
  await waitFor(() => expect(within(select).getAllByRole("option").length).toBeGreaterThan(1));
  fireEvent.change(select, { target: { value: "hsa1" } });
  fireEvent.click(screen.getByText("Save HSA"));
  return screen.findByRole("alertdialog");
}

test("starts off when nothing is saved, and a failed read still shows the switch, off", async () => {
  render(<HealthPotSettings dataLayer={layer()} />);
  expect((await screen.findByRole("switch", { name: "I have an HSA" })).getAttribute("aria-checked")).toBe("false");
  cleanup();
  render(<HealthPotSettings dataLayer={layer(OFF, { getState: async () => { throw new Error("down"); } })} />);
  expect((await screen.findByRole("switch", { name: "I have an HSA" })).getAttribute("aria-checked")).toBe("false");
});

test("switching on asks first, names the account and every figure that can move; Cancel saves nothing", async () => {
  const l = layer();
  render(<HealthPotSettings dataLayer={l} />);
  const dialog = await switchOnWithAccount();
  const text = dialog.textContent ?? "";
  expect(text).toContain("Switch on the HSA?");
  expect(text).toContain("Toy Health Savings");
  expect(text).toContain("income totals");
  expect(text).toContain("saving totals");
  expect(text).toContain("Your paycheck benefit and your salary figures do not change.");
  expect(text).not.toContain("owes");
  fireEvent.click(within(dialog).getByText("Cancel"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(l.savePot).not.toHaveBeenCalled();
  expect(l.setAccount).not.toHaveBeenCalled();
});

test("Switch on saves the settings and the account in one call", async () => {
  const l = layer();
  render(<HealthPotSettings dataLayer={l} />);
  const dialog = await switchOnWithAccount();
  fireEvent.click(within(dialog).getByText("Switch on"));
  await waitFor(() => expect(l.savePot).toHaveBeenCalledTimes(1));
  expect(l.savePot).toHaveBeenCalledWith({ on: true, name: "HSA", startMonth: MONTH, categories: ["Medical", "Dental"], accountId: "hsa1" });
  expect(l.setAccount).not.toHaveBeenCalled();
});

test("with a share-of-pay charity pot, the confirmation says what it owes goes down", async () => {
  render(<HealthPotSettings dataLayer={layer()} shareOfPayPotName="Charity" />);
  const dialog = await switchOnWithAccount();
  expect(dialog.textContent).toContain("What Charity owes is a share of your income");
});

test("a refusal shows under the account and the switch reads off again", async () => {
  const l = layer(OFF, { savePot: vi.fn(async () => { throw new Error("This account is the charity pot's account. An account can be one or the other."); }) });
  render(<HealthPotSettings dataLayer={l} />);
  const dialog = await switchOnWithAccount();
  fireEvent.click(within(dialog).getByText("Switch on"));
  expect(await screen.findByText("This account is the charity pot's account. An account can be one or the other.")).toBeTruthy();
  expect(screen.getByRole("switch", { name: "I have an HSA" }).getAttribute("aria-checked")).toBe("false");
});

test("typing 4,000 as the limit and saving saves this year's limit", async () => {
  const l = layer(ON);
  render(<HealthPotSettings dataLayer={l} />);
  const box = await screen.findByLabelText(`My limit for ${YEAR}`);
  fireEvent.change(box, { target: { value: "4,000" } });
  fireEvent.click(screen.getByText("Save HSA"));
  await waitFor(() => expect(l.setLimit).toHaveBeenCalledWith(YEAR, 400000));
  // Already on with the same account: no confirmation.
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("a carried limit shows the note, and Confirm saves the carried amount", async () => {
  const l = layer({ ...ON, limits: [{ year: YEAR - 1, limitCents: 385000, confirmed: true }] });
  render(<HealthPotSettings dataLayer={l} />);
  expect(await screen.findByText("Using last year's limit of $3,850.00. Confirm it or type this year's.")).toBeTruthy();
  fireEvent.click(screen.getByText("Confirm"));
  await waitFor(() => expect(l.setLimit).toHaveBeenCalledWith(YEAR, 385000));
});

test("with no limit, the card asks for one", async () => {
  render(<HealthPotSettings dataLayer={layer(ON)} />);
  expect(await screen.findByText(`Type your limit for ${YEAR} to see how much room is left.`)).toBeTruthy();
});

test("saving a change while on with the same account does not ask", async () => {
  const l = layer(ON);
  render(<HealthPotSettings dataLayer={l} />);
  const name = await screen.findByLabelText("Name");
  fireEvent.change(name, { target: { value: "Family HSA" } });
  fireEvent.click(screen.getByText("Save HSA"));
  await waitFor(() => expect(l.savePot).toHaveBeenCalledWith({ on: true, name: "Family HSA", startMonth: "2026-01", categories: ["Medical", "Dental"] }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("unticking every category is refused and saves nothing", async () => {
  const l = layer(ON);
  render(<HealthPotSettings dataLayer={l} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Medical" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Dental" }));
  fireEvent.click(screen.getByText("Save HSA"));
  expect(await screen.findByText("Tick at least one category that counts as medical spending.")).toBeTruthy();
  expect(l.savePot).not.toHaveBeenCalled();
});

test("the giving category is not offered", async () => {
  render(<HealthPotSettings dataLayer={layer(ON, { getCategories: async () => ["Medical", "Dental", "Groceries", "Charity"] })} />);
  await screen.findByRole("checkbox", { name: "Groceries" });
  expect(screen.getByRole("checkbox", { name: "Medical" })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Dental" })).toBeTruthy();
  expect(screen.queryByRole("checkbox", { name: "Charity" })).toBeNull();
});

test("earlier accounts are named, and Forget asks first", async () => {
  const l = layer({ ...ON, earlierAccountIds: ["hsa0"] });
  render(<HealthPotSettings dataLayer={l} />);
  expect(await screen.findByText("Earlier HSA accounts still counted: Toy Old Health.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Forget Toy Old Health" }));
  let dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("Forget Toy Old Health?");
  expect(dialog.textContent).toContain("Its deposits and paybacks will no longer count in your HSA. Use this if the account was picked by mistake.");
  fireEvent.click(within(dialog).getByText("Cancel"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(l.forgetAccount).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Forget Toy Old Health" }));
  dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Forget" }));
  await waitFor(() => expect(l.forgetAccount).toHaveBeenCalledWith("hsa0"));
});

test("with no earlier accounts there is no line for them", async () => {
  render(<HealthPotSettings dataLayer={layer(ON)} />);
  await screen.findByLabelText("Name");
  expect(screen.queryByText(/Earlier HSA accounts/)).toBeNull();
});
