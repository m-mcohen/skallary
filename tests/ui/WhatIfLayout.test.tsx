// @vitest-environment jsdom
// tests/ui/WhatIfLayout.test.tsx
// The What if screen's reading order the ladder, with Your income,
// on the left and the what-if's list on the right; on a phone they stack ladder first.
// Income while this is on folds open and shut, open at first, remembered on this computer.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import WhatIfSection, { type WhatIfDataLayer } from "../../src/ui/what-if/WhatIfSection";
import { INCOME_OPEN_KEY } from "../../src/ui/what-if/IncomeCard";
import type { Scenario } from "../../src/domain/scenario";
import type { WhatIf } from "../../src/domain/what-if";
import type { BudgetLine } from "../../src/domain/plan-types";
import type { Db } from "../../src/ui/lib/db";
import { DEFAULT_SALARY_ASSUMPTIONS } from "../../src/domain/salary";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const line = (planningCategory: string, amountCents: number): BudgetLine => ({ planId: "p1", planningCategory, period: null, amountCents });
const LINES = [line("Rent", 250_000), line("Groceries", 90_000), line("Charity", 50_000)];
const scenario: Scenario = { id: "w1", planId: "p1", name: "Offer A", isDefault: false, income: { kind: "plan" }, expenseDeltas: [], createdAt: "" };
const whatIf: WhatIf = { scenarioId: "w1", salaryGrossAnnualCents: null, salaryFromPeriod: null, changes: [], rows: [] };

function layer(): WhatIfDataLayer {
  return {
    loadDb: async () => ({}) as Db,
    listScenarios: async () => [scenario],
    listWhatIfs: async () => [whatIf],
    saveWhatIf: vi.fn(async () => {}),
    createWhatIf: vi.fn(async () => whatIf),
    upsertScenario: vi.fn(async () => {}),
    deleteScenario: vi.fn(async () => {}),
    getBudgetLines: async () => LINES,
    getSalarySettings: async () => ({ ...DEFAULT_SALARY_ASSUMPTIONS, currentSalary: { kind: "gross", grossAnnualCents: 12_000_000, fromPeriod: "2026-11" } }),
    listGoals: async () => [],
    getAccounts: async () => [],
    getAccountBalances: async () => [],
    listGoalAccountLinks: async () => [],
    getTransactions: async () => [],
    listWishlistItems: async () => [],
  };
}

const renderScreen = () => render(<WhatIfSection planId="p1" dataLayer={layer()} onChanged={vi.fn()} />);

describe("the What if screen's reading order", () => {
  test("the ladder comes before the list, so it sits on the left and first on a phone", async () => {
    renderScreen();
    const ladder = await screen.findByTestId("ladder-panel");
    const list = screen.getByText("What this what-if includes").closest("[data-slot='card']")!;
    expect(ladder.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ladder.parentElement).toBe(list.parentElement);
    expect(ladder.parentElement!.className).toContain("lg:grid-cols-2");
  });
});

describe("Income while this is on", () => {
  test("is open at first, folds shut to one line naming the salary, and is remembered", async () => {
    const { unmount } = renderScreen();
    const toggle = await screen.findByRole("button", { name: "Income while this is on" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("radio", { name: "Current salary" })).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("radio", { name: "Current salary" })).toBeNull();
    expect(screen.getByTestId("income-shut-summary").textContent).toMatch(/Current salary\. Settings, Salary: \$120,000 a year/);
    expect(window.localStorage.getItem(INCOME_OPEN_KEY)).toBe("false");
    unmount();
    renderScreen();
    expect((await screen.findByRole("button", { name: "Income while this is on" })).getAttribute("aria-expanded")).toBe("false");
  });
});

// Task 3.5, rows 78-87: the What if screen's explanations, one short line each. Rows 83 and 84 moved to the Help panel.
describe("copy rows 78-87: What if", () => {
  test("income, ladder and includes cards read short, and the moved ladder lines are gone from the page", async () => {
    renderScreen();
    const ladder = await screen.findByTestId("ladder-panel");
    // Row 78 and 79.
    expect(screen.getByText("Base salary only; a bonus is never counted.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/It moves the Forecast, and its charity share/);
    fireEvent.click(screen.getByRole("radio", { name: "A different salary" }));
    expect(screen.getByText("Leave blank to start with your current salary.")).toBeTruthy();
    // Row 80 (override): the tax caveat stays on the page.
    expect(within(ladder).getByText("Base salary only. State and local tax are not estimated unless you add your pay stub.")).toBeTruthy();
    // Row 81 and 82.
    const list = screen.getByText("What this what-if includes").closest("[data-slot='card']") as HTMLElement;
    expect(list.textContent).toMatch(/Budget before these changes \$[\d,.]+\. Switch a row off to leave it out\./);
    expect(document.body.textContent).not.toMatch(/everywhere while this what-if is on/);
    expect(screen.getByText("Goal savings are set on the Goals screen. New goals start off.")).toBeTruthy();
    // Rows 83 and 84 moved to Help; 85 to 87 are the short lines.
    expect(ladder.textContent).not.toMatch(/Each step's cost, then the yearly base salary needed/);
    expect(ladder.textContent).not.toMatch(/moves the line above Take-home/);
    expect(within(ladder).getByTestId("price-month").textContent).toBe("Priced for a usual month, with every row that is switched on.");
    expect(ladder.textContent).toContain("Take-home, less expenses and every row switched on, is what is left over. One-time costs are not counted.");
    expect(ladder.textContent).not.toMatch(/Your salary as an income statement/);
    // Row 87: open "Salary you would need".
    fireEvent.click(within(ladder).getByRole("button", { name: /Salary you would need/ }));
    expect(within(ladder).getByText("The yearly base salary that just covers each total.")).toBeTruthy();
    expect(ladder.textContent).not.toMatch(/rounded to the whole dollar/);
  });
});
