// @vitest-environment jsdom
//
// The charity pot is a tenth of pay into the bank (after tax and benefits); figures below re-worked by hand.
//
// Settings, Salary
// holds the current salary (a yearly base salary with a start month, or the
// monthly amount that hits the bank) and an optional additional salary (a W-2
// salary taxed jointly, or a monthly amount with no tax math).
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import CurrentSalaryCard from "../../src/ui/CurrentSalaryCard";
import type { Db } from "../../src/ui/lib/db";
import type { SalaryAssumptions } from "../../src/domain/salary";
import type { IncomeSettings } from "../../src/domain/income";

afterEach(cleanup);

const BASE: SalaryAssumptions = { premiumMonthlyCents: 50_000, maaserRate: 0.1, children: 1 };

function layer(stored: SalaryAssumptions) {
  const setIncome = vi.fn(async (_db: Db, _i: IncomeSettings) => {});
  return { setIncome, dataLayer: { loadDb: async () => ({}) as Db, getSalarySettings: async () => stored, setIncome } };
}

test("enters a yearly base salary and a W-2 additional salary, and saves both", async () => {
  const { setIncome, dataLayer } = layer(BASE);
  const onChanged = vi.fn();
  const { findByText, getByText, getByLabelText } = render(<CurrentSalaryCard dataLayer={dataLayer} onChanged={onChanged} />);
  fireEvent.click(await findByText("Yearly base salary"));
  fireEvent.change(getByLabelText("Yearly base salary, before tax"), { target: { value: "120,000" } });
  fireEvent.change(getByLabelText("Salary starts"), { target: { value: "2026-11" } });
  fireEvent.click(getByText("W-2 salary, taxed with yours"));
  fireEvent.change(getByLabelText("Additional yearly salary, before tax"), { target: { value: "50000" } });
  fireEvent.change(getByLabelText("Additional salary starts"), { target: { value: "2027-01" } });
  fireEvent.click(getByText("Save salary"));
  await waitFor(() =>
    expect(setIncome).toHaveBeenCalledWith(expect.anything(), {
      currentSalary: { kind: "gross", grossAnnualCents: 12_000_000, fromPeriod: "2026-11" },
      additionalSalary: { kind: "w2", grossAnnualCents: 5_000_000, fromPeriod: "2027-01" },
      // No pay schedule and no paycheck figure typed, so the taxes and the
      // premium are estimated (the yearly firm-tax boxes became paycheck boxes).
      paySchedule: null,
      paycheck: { federalCents: null, payrollCents: null, premiumCents: null },
    })
  );
  expect(onChanged).toHaveBeenCalled();
});

test("shows what a yearly base salary leaves in the bank each month, worked the way the ladder works", async () => {
  const { dataLayer } = layer({ ...BASE, currentSalary: { kind: "gross", grossAnnualCents: 13_000_000, fromPeriod: "2026-11" } });
  const { findByTestId } = render(<CurrentSalaryCard dataLayer={dataLayer} />);
  // A $130,000 salary with a $500 premium. Hand check: 124,000 taxed wages, less 9,486 payroll
  // tax and 8,320 federal tax, is 106,194 a year; over 12 months, $8,849.50 reaches the bank;
  // the charity pot is a tenth of it ($884.95, whole cents).
  const line = await findByTestId("current-salary-bank");
  await waitFor(() => expect(line.textContent).toMatch(/\$8,849\.50 a month/));
  expect(line.textContent).toMatch(/\$884\.95 a month/);
});

test("loads a saved monthly take-home into its own box", async () => {
  const { dataLayer } = layer({ ...BASE, currentSalary: { kind: "take-home", monthlyCents: 900_000, fromPeriod: "2026-11" } });
  const { findByLabelText } = render(<CurrentSalaryCard dataLayer={dataLayer} />);
  const box = (await findByLabelText("Monthly pay, the amount that hits the bank")) as HTMLInputElement;
  await waitFor(() => expect(box.value).toBe("9,000.00"));
});

test("a salary with no start month is caught before saving, in words", async () => {
  const { setIncome, dataLayer } = layer(BASE);
  const { findByText, getByText, getByLabelText } = render(<CurrentSalaryCard dataLayer={dataLayer} />);
  fireEvent.click(await findByText("Monthly pay into the bank"));
  fireEvent.change(getByLabelText("Monthly pay, the amount that hits the bank"), { target: { value: "9000" } });
  // The month starts as this month (already being paid); emptied, it is caught.
  fireEvent.change(getByLabelText("Salary starts"), { target: { value: "" } });
  fireEvent.click(getByText("Save salary"));
  await findByText("Pick the month your salary starts.");
  expect(setIncome).not.toHaveBeenCalled();
});

test("None clears both", async () => {
  const { setIncome, dataLayer } = layer({ ...BASE, currentSalary: { kind: "gross", grossAnnualCents: 12_000_000, fromPeriod: "2026-11" } });
  const { findByLabelText, getAllByText, getByText } = render(<CurrentSalaryCard dataLayer={dataLayer} />);
  await findByLabelText("Yearly base salary, before tax");
  fireEvent.click(getAllByText("None")[0]);
  fireEvent.click(getByText("Save salary"));
  // With no yearly salary there are no firm tax figures either.
  // Nor paycheck tax figures; no schedule or premium was typed.
  await waitFor(() =>
    expect(setIncome).toHaveBeenCalledWith(expect.anything(), {
      currentSalary: null,
      additionalSalary: null,
      firmTaxes: { federalAnnualCents: null, payrollAnnualCents: null },
      paySchedule: null,
      paycheck: { federalCents: null, payrollCents: null, premiumCents: null },
    })
  );
});

test("with Partner off, the W-2 tax paragraph is not on the card (row 117 moved it to Help)", async () => {
  const { configureHouseholdFeaturesStore } = await import("../../src/ui/lib/household-features-store");
  const { STANDARD_HOUSEHOLD_FEATURES } = await import("../../src/domain/household-features");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/household-features")
    ? Response.json({ ...STANDARD_HOUSEHOLD_FEATURES, partner: false })
    : new Response(null, { status: 404 })));
  try {
    configureHouseholdFeaturesStore();
    const { findByText, queryByText } = render(<CurrentSalaryCard dataLayer={layer(BASE).dataLayer} />);
    await findByText("Current salary");
    expect(queryByText(/A W-2 salary is taxed with yours/)).toBeNull();
    expect(queryByText(/Social Security and Medicare on each salary/)).toBeNull();
    expect(queryByText(/each of you/)).toBeNull();
  } finally {
    vi.unstubAllGlobals();
    configureHouseholdFeaturesStore();
  }
});

// Current pay, and a later start month (the Forecast counts no pay before it).
const TODAY = "2026-12-09";
const FUTURE_NOTE = "This salary is counted starting in February 2027. If you are paid now, enter your current pay and add the new job as a what-if.";

test("a new salary is already being paid: it saves from this month", async () => {
  const { setIncome, dataLayer } = layer(BASE);
  const { findByText, getByText, getByLabelText, getByRole, queryByTestId } = render(<CurrentSalaryCard dataLayer={dataLayer} today={TODAY} />);
  fireEvent.click(await findByText("Monthly pay into the bank"));
  expect(getByRole("button", { name: "Already being paid" }).getAttribute("aria-pressed")).toBe("true");
  expect((getByLabelText("Salary starts") as HTMLInputElement).value).toBe("2026-12");
  expect(queryByTestId("salary-future-note")).toBeNull();
  fireEvent.change(getByLabelText("Monthly pay, the amount that hits the bank"), { target: { value: "9000" } });
  fireEvent.click(getByText("Save salary"));
  await waitFor(() => expect(setIncome).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ currentSalary: { kind: "take-home", monthlyCents: 900_000, fromPeriod: "2026-12" } })));
});

test("a saved start month is kept, and Already being paid goes back to it", async () => {
  const { setIncome, dataLayer } = layer({ ...BASE, currentSalary: { kind: "take-home", monthlyCents: 900_000, fromPeriod: "2026-03" } });
  const { findByLabelText, getByText, getByLabelText, getByRole } = render(<CurrentSalaryCard dataLayer={dataLayer} today={TODAY} />);
  await waitFor(async () => expect(((await findByLabelText("Salary starts")) as HTMLInputElement).value).toBe("2026-03"));
  fireEvent.click(getByRole("button", { name: "Starts in a later month" }));
  expect((getByLabelText("Salary starts") as HTMLInputElement).value).toBe("2027-01");
  fireEvent.click(getByRole("button", { name: "Already being paid" }));
  expect((getByLabelText("Salary starts") as HTMLInputElement).value).toBe("2026-03");
  fireEvent.click(getByText("Save salary"));
  await waitFor(() => expect(setIncome).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ currentSalary: { kind: "take-home", monthlyCents: 900_000, fromPeriod: "2026-03" } })));
});

test("a later start month is allowed, with the note; setup adds how to keep current pay", async () => {
  const { setIncome, dataLayer } = layer(BASE);
  const view = render(<CurrentSalaryCard dataLayer={dataLayer} today={TODAY} />);
  fireEvent.click(await view.findByText("Yearly base salary"));
  fireEvent.change(view.getByLabelText("Yearly base salary, before tax"), { target: { value: "120,000" } });
  fireEvent.change(view.getByLabelText("Salary starts"), { target: { value: "2027-02" } });
  expect(view.getByRole("button", { name: "Starts in a later month" }).getAttribute("aria-pressed")).toBe("true");
  expect(view.getByTestId("salary-future-note").textContent).toBe(FUTURE_NOTE);
  fireEvent.click(view.getByText("Save salary"));
  await waitFor(() => expect(setIncome).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ currentSalary: { kind: "gross", grossAnnualCents: 12_000_000, fromPeriod: "2027-02" } })));
  cleanup();
  const setup = render(<CurrentSalaryCard dataLayer={layer({ ...BASE, currentSalary: { kind: "gross", grossAnnualCents: 12_000_000, fromPeriod: "2027-02" } }).dataLayer} today={TODAY} inSetup />);
  await waitFor(() => expect(setup.getByTestId("salary-future-note").textContent).toBe("This salary is counted starting in February 2027. Starting a new job? Keep your current pay here and add the new job as a what-if."));
});

// Task 3.5, rows 116-120 (row 117 moved to Help in Task 3.6; 118 and 120 carry the owner's overrides).
test("copy rows 116, 118, 119 and 120: the card's lines are short, and the state-and-local-tax warning stays", async () => {
  const gross = { ...BASE, currentSalary: { kind: "gross" as const, grossAnnualCents: 13_000_000, fromPeriod: "2026-11" } };
  const { dataLayer } = layer(gross);
  const view = render(<CurrentSalaryCard dataLayer={dataLayer} />);
  const line = await view.findByTestId("current-salary-bank");
  await waitFor(() => expect(line.textContent).toMatch(/\$8,849\.50 a month/));
  // 116
  expect(view.getByText("What you earn now. The Forecast counts it from the month it starts.")).toBeTruthy();
  expect(view.container.textContent).not.toMatch(/With an additional salary, Salary needed is your salary given that one/);
  // 118: a blank box can keep a saved figure, so "Blank boxes are estimated" would read falsely; the state-tax warning stays.
  expect(view.container.textContent).toContain("Type what comes out of one paycheck, as the pay stub shows it. Blank boxes keep saved figures or use an estimate. State and local taxes are not estimated.");
  expect(view.container.textContent).not.toMatch(/Benefits are typed below/);
  // 120: one sentence on the bank line, then the state-and-local-tax sentence.
  expect(line.textContent).toMatch(/^After tax and benefits, about \$8,849\.50 a month reaches the bank\. .+ on it: \$884\.95 a month\. State and local taxes: not estimated\.$/);
  expect(line.textContent).not.toMatch(/once everything has started|Taxes: estimated/);
  cleanup();
  // 119: with Monthly pay into the bank the tax boxes go, and the line points to the yearly choice.
  const monthly = render(<CurrentSalaryCard dataLayer={layer({ ...BASE, currentSalary: { kind: "take-home", monthlyCents: 900_000, fromPeriod: "2026-11" } }).dataLayer} />);
  await monthly.findByText("Pick Yearly base salary above to type pay stub tax figures.");
  expect(monthly.container.textContent).not.toMatch(/Tax figures from the pay stub go with a yearly base salary/);
});
