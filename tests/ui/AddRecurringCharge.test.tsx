// @vitest-environment jsdom
// tests/ui/AddRecurringCharge.test.tsx -- "Add a recurring charge" on the Recurring screen: the switch, the
// rhythm preselected by the tab it was opened from, the list from the spending, a save exactly as Mark as
// recurring saves, the "Not in my spending yet" checks, and the saves for Every month and Every year. Also the
// Monthly tab's expected charge: shown as Expected, counted in Remaining due, with Edit and a confirmed Remove.
// Names are invented.
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AddRecurringCharge from "../../src/ui/recurring/AddRecurringCharge";
import BillsSection from "../../src/ui/BillsSection";
import type { NormalizedTxn } from "../../src/domain/types";
import type { RecurringChoiceInput } from "../../src/domain/recurring-choices";
import type { ExpectedCharge } from "../../src/domain/expected-charges";

beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver ??= RO;
});
afterEach(cleanup);

const TODAY = "2026-12-11";
const pay = (id: string, date: string, cents: number, payee: string, accountId = "checking"): NormalizedTxn =>
  ({ sourceTransactionId: id, accountId, date, amountCents: -cents, payee, merchant: null, sourceCategory: "Shopping", isTransfer: false, sourceUpdatedAt: null }) as NormalizedTxn;

const txns = [
  ...["2026-09-15", "2026-10-15", "2026-11-15"].map((d, i) => pay(`s${i}`, d, 1599, "Example Streaming")),
  pay("g1", "2026-10-28", 4500, "Northgate Fitness"),
  pay("g2", "2026-11-28", 4500, "Northgate Fitness"),
  pay("c1", "2026-03-04", 12000, "Example Club", "rewards"),
];
const accounts = [
  { id: "checking", name: "Checking", type: "depository", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" },
  { id: "rewards", name: "Rewards Card", type: "credit", institution: null, currency: "USD", isOwned: true, includeInSpend: true, owner: "me" },
];

const layer = () => ({
  loadDb: async () => ({ base: "" }),
  getTransactions: async () => txns,
  getAccounts: async () => accounts,
  getRules: async () => [],
  getAdjustments: async () => [],
  getCategoryMappings: async () => ({}),
  getRecurringChoices: async () => [],
  getMerchantRenames: async () => [],
  getZelleMemoNames: async () => false,
  getBudgetLines: async () => [
    { planId: "p", planningCategory: "Memberships", period: null, amountCents: 10000 },
    { planId: "p", planningCategory: "Insurance", period: null, amountCents: 50000 },
  ],
  saveRecurringChoice: vi.fn(async (_db: unknown, _c: RecurringChoiceInput) => {}),
  addExpectedCharge: vi.fn(async () => ({})),
  addYearlyBill: vi.fn(async () => ({})),
});

async function open(from: "monthly" | "yearly", l = layer()) {
  const onAdded = vi.fn();
  render(<AddRecurringCharge from={from} planId="p" onAdded={onAdded} dataLayer={l as never} asOfDate={TODAY} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Add a recurring charge" }));
  const dialog = await screen.findByRole("dialog", { name: "Add a recurring charge" });
  return { dialog, onAdded, l };
}
const pressed = (dialog: HTMLElement, group: string) =>
  within(within(dialog).getByRole("group", { name: group })).getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);

describe("From my spending", () => {
  test("lists payees not yet recurring, newest first, with account, last paid and how often; once for one payment", async () => {
    const { dialog } = await open("monthly");
    const list = await within(dialog).findByRole("list", { name: "Charges from your spending" });
    const rows = within(list).getAllByRole("button").map((b) => b.textContent);
    expect(rows).toEqual([
      "Northgate Fitness$45.00Checking · last paid Nov 28 · 2 times in the last 12 months",
      "Example Club$120.00Rewards Card · last paid Mar 4 · once in the last 12 months",
    ]);
    expect(pressed(dialog, "Where the charge comes from")).toEqual(["From my spending"]);
  });

  test("opened from Monthly, Every month is chosen; from Yearly, Every year", async () => {
    const monthly = await open("monthly");
    expect(pressed(monthly.dialog, "How often")).toEqual(["Every month"]);
    cleanup();
    const yearly = await open("yearly");
    expect(pressed(yearly.dialog, "How often")).toEqual(["Every year"]);
  });

  test("the search narrows the list", async () => {
    const { dialog } = await open("monthly");
    await within(dialog).findByRole("list", { name: "Charges from your spending" });
    fireEvent.change(within(dialog).getByLabelText("Search a store or company"), { target: { value: "club" } });
    expect(within(within(dialog).getByRole("list")).getAllByRole("button").map((b) => b.textContent?.slice(0, 12))).toEqual(["Example Club"]);
  });

  test("picking a row preselects the app's guess, says where it will show, and saves exactly as Mark as recurring", async () => {
    const user = userEvent.setup();
    const { dialog, onAdded, l } = await open("yearly");
    await user.click(await within(dialog).findByRole("button", { name: /^Northgate Fitness/ }));
    expect(within(dialog).getByRole("button", { name: /^Northgate Fitness/ }).getAttribute("aria-pressed")).toBe("true");
    expect(pressed(dialog, "How often")).toEqual(["Every month"]);
    expect(within(dialog).getByTestId("add-recurring-result").textContent).toBe("Northgate Fitness will show under Recurring: Monthly, next expected about Dec 28.");
    await user.click(within(dialog).getByRole("checkbox", { name: "Only charges of about $45.00" }));
    await user.click(within(dialog).getByRole("button", { name: "Add recurring charge" }));
    expect(l.saveRecurringChoice).toHaveBeenCalledWith(expect.anything(), {
      payeeKey: "northgate fitness", accountId: "checking", choice: "recurring", cadence: "monthly", label: "Northgate Fitness", amountCents: 4500,
    });
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith("monthly"));
  });

  test("a payee paid once takes the tab's rhythm and is saved for the Yearly tab", async () => {
    const user = userEvent.setup();
    const { dialog, onAdded, l } = await open("yearly");
    await user.click(await within(dialog).findByRole("button", { name: /^Example Club/ }));
    expect(within(dialog).getByTestId("add-recurring-result").textContent).toBe("Example Club will show under Recurring: Yearly, next expected about Mar 4, 2027.");
    await user.click(within(dialog).getByRole("button", { name: "Add recurring charge" }));
    expect(l.saveRecurringChoice).toHaveBeenCalledWith(expect.anything(), { payeeKey: "example club", accountId: "rewards", choice: "recurring", cadence: "annual", label: "Example Club" });
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith("yearly"));
  });

  test("with nothing picked, the button says what to do and saves nothing", async () => {
    const user = userEvent.setup();
    const { dialog, l } = await open("monthly");
    await within(dialog).findByRole("list", { name: "Charges from your spending" });
    await user.click(within(dialog).getByRole("button", { name: "Add recurring charge" }));
    expect(within(dialog).getByRole("alert").textContent).toBe("Pick a charge from the list.");
    expect(l.saveRecurringChoice).not.toHaveBeenCalled();
  });
});

describe("Not in my spending yet", () => {
  async function expectedForm(from: "monthly" | "yearly" = "monthly") {
    const user = userEvent.setup();
    const opened = await open(from);
    await within(opened.dialog).findByRole("list", { name: "Charges from your spending" });
    await user.click(within(opened.dialog).getByRole("button", { name: "Not in my spending yet" }));
    return { ...opened, user };
  }
  async function fill(dialog: HTMLElement, user: ReturnType<typeof userEvent.setup>, first = "2027-01-05") {
    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "Northgate Fitness");
    await user.type(within(dialog).getByRole("textbox", { name: "Amount" }), "45");
    await user.click(within(dialog).getByRole("combobox", { name: "Budget line" }));
    await user.click(await screen.findByRole("option", { name: "Memberships" }));
    fireEvent.change(within(dialog).getByLabelText("First payment"), { target: { value: first } });
  }

  test("a fixed field clears the last error", async () => {
    const { dialog, user } = await expectedForm();
    await user.click(within(dialog).getByRole("button", { name: "Add expected charge" }));
    expect(within(dialog).getByRole("alert").textContent).toBe("Enter the name, as it will show on your statement.");
    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "N");
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  test("each missing field is named in plain words, and nothing is saved", async () => {
    const { dialog, user, l } = await expectedForm();
    const add = within(dialog).getByRole("button", { name: "Add expected charge" });
    await user.click(add);
    expect(within(dialog).getByRole("alert").textContent).toBe("Enter the name, as it will show on your statement.");
    await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "Northgate Fitness");
    await user.click(add);
    expect(within(dialog).getByRole("alert").textContent).toBe("Enter an amount above zero, like 45 or 45.00.");
    await user.type(within(dialog).getByRole("textbox", { name: "Amount" }), "45");
    await user.click(add);
    expect(within(dialog).getByRole("alert").textContent).toBe("Pick a budget line.");
    await user.click(within(dialog).getByRole("combobox", { name: "Budget line" }));
    await user.click(await screen.findByRole("option", { name: "Memberships" }));
    await user.click(add);
    expect(within(dialog).getByRole("alert").textContent).toBe("Pick the date of the first payment.");
    fireEvent.change(within(dialog).getByLabelText("First payment"), { target: { value: "2026-12-10" } });
    await user.click(add);
    expect(within(dialog).getByRole("alert").textContent).toBe("The first payment is in the past. Pick today or a later date.");
    expect(l.addExpectedCharge).not.toHaveBeenCalled();
    expect(l.addYearlyBill).not.toHaveBeenCalled();
  });

  test("Every month saves an expected charge and says where it will show", async () => {
    const { dialog, user, l, onAdded } = await expectedForm();
    await fill(dialog, user);
    expect(within(dialog).getByTestId("add-recurring-result").textContent).toBe(
      "Northgate Fitness will show under Recurring: Monthly as expected, $45.00 due about the 5th, starting January. When a charge from Northgate Fitness of about $45.00 comes in, it joins this one."
    );
    await user.click(within(dialog).getByRole("button", { name: "Add expected charge" }));
    expect(l.addExpectedCharge).toHaveBeenCalledWith({ label: "Northgate Fitness", amountCents: 4500, planningCategory: "Memberships", accountId: null, firstPayment: "2027-01-05" });
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith("monthly"));
  });

  test("Every year (preselected from Yearly) saves a yearly bill due in the first payment's month", async () => {
    const { dialog, user, l, onAdded } = await expectedForm("yearly");
    expect(pressed(dialog, "How often")).toEqual(["Every year"]);
    await fill(dialog, user, "2027-03-05");
    expect(within(dialog).getByTestId("add-recurring-result").textContent).toBe(
      "Northgate Fitness will show under Recurring: Yearly as a yearly bill, $45.00 due each March, the first in March 2027. When a payment to Northgate Fitness comes in, it is marked paid."
    );
    await user.click(within(dialog).getByRole("button", { name: "Add expected charge" }));
    expect(l.addYearlyBill).toHaveBeenCalledWith({
      label: "Northgate Fitness", planningCategory: "Memberships", payeeKey: "Northgate Fitness", accountId: null, amountCents: 4500, months: ["03"], takeOutOfLine: false,
    });
    expect(l.addExpectedCharge).not.toHaveBeenCalled();
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith("yearly"));
  });

  test("a refusal from the app stays in the dialog with its words", async () => {
    const l = { ...layer(), addExpectedCharge: vi.fn(async () => { throw new Error("That budget line is not in your budget. Pick one of your budget lines for this charge."); }) };
    const user = userEvent.setup();
    const { dialog, onAdded } = await open("monthly", l);
    await within(dialog).findByRole("list", { name: "Charges from your spending" });
    await user.click(within(dialog).getByRole("button", { name: "Not in my spending yet" }));
    await fill(dialog, user);
    await user.click(within(dialog).getByRole("button", { name: "Add expected charge" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("That budget line is not in your budget. Pick one of your budget lines for this charge.");
    expect(onAdded).not.toHaveBeenCalled();
  });
});

describe("an expected charge on Recurring: Monthly", () => {
  const gym: ExpectedCharge = { id: 7, label: "Northgate Fitness", amountCents: 4500, planningCategory: "Memberships", accountId: null, dayOfMonth: 5, startMonth: "2026-12", createdAt: "2026-12-01T00:00:00.000Z", archivedAt: null };
  const screenLayer = (expected: ExpectedCharge[], extra: Record<string, unknown> = {}) => ({
    loadDb: async () => ({ base: "" }),
    getAccounts: async () => accounts,
    getTransactions: async () => txns.filter((t) => t.payee === "Example Streaming"),
    getRules: async () => [],
    getAdjustments: async () => [],
    getCategoryMappings: async () => ({}),
    getCategorySettings: async () => [],
    getRecurringChoices: async () => [],
    getMerchantRenames: async () => [],
    getZelleMemoNames: async () => false,
    getExpectedCharges: async () => expected,
    saveRecurringChoice: async () => {},
    deleteRecurringChoice: async () => {},
    ...extra,
  });

  test("shows marked Expected with its amount, says Not seen yet once its day has passed, and counts in Remaining due", async () => {
    render(<BillsSection dataLayer={screenLayer([gym])} asOfDate={TODAY} />);
    const row = await screen.findByTestId("expected-row-Northgate Fitness");
    expect(row.textContent).toContain("Expected");
    expect(row.textContent).toContain("$45.00");
    expect(row.textContent).toContain("Not seen yet, due Dec 5");
    // Example Streaming ($15.99, due Dec 15) plus the gym.
    expect(screen.getByTestId("recurring-due").textContent).toBe("$60.99");
    expect(screen.getByTestId("recurring-expected").textContent).toBe("$60.99");
  });

  test("Remove asks first, then removes it and reads again", async () => {
    const user = userEvent.setup();
    let expected = [gym];
    const removeExpectedCharge = vi.fn(async () => { expected = []; });
    render(<BillsSection dataLayer={screenLayer([], { getExpectedCharges: async () => expected, removeExpectedCharge })} asOfDate={TODAY} />);
    const card = await screen.findByTestId("expected-charges");
    expect(within(card).getByText(/\$45\.00 due about the 5th, from December 2026/)).toBeTruthy();
    await user.click(within(card).getByRole("button", { name: "Remove Northgate Fitness" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(removeExpectedCharge).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Remove charge" }));
    await waitFor(() => expect(removeExpectedCharge).toHaveBeenCalledWith(7));
    await waitFor(() => expect(screen.queryByTestId("expected-row-Northgate Fitness")).toBeNull());
    expect(screen.getByTestId("recurring-due").textContent).toBe("$15.99");
  });

  test("Edit saves the changed amount", async () => {
    const user = userEvent.setup();
    const updateExpectedCharge = vi.fn(async () => ({}));
    render(<BillsSection dataLayer={screenLayer([gym], { updateExpectedCharge })} asOfDate={TODAY} />);
    await user.click(await screen.findByRole("button", { name: "Edit Northgate Fitness" }));
    const dialog = await screen.findByRole("dialog", { name: "Change Northgate Fitness" });
    const amount = within(dialog).getByRole("textbox", { name: "Amount" });
    await user.clear(amount);
    await user.type(amount, "50");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    // The first payment (Dec 5) has passed, and an edit may keep it.
    await waitFor(() => expect(updateExpectedCharge).toHaveBeenCalledWith(7, { label: "Northgate Fitness", amountCents: 5000, planningCategory: "Memberships", accountId: null, firstPayment: "2026-12-05" }));
  });
});
