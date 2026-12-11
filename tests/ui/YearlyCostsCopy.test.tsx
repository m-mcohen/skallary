// @vitest-environment jsdom
// tests/ui/YearlyCostsCopy.test.tsx
//
// Task 3.5, rows 64-67: the Yearly bills, Raises and Holiday calendars cards are named by their titles, with no
// description line, and the holiday import line is one short sentence. The data calls are replaced by invented rows.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("../../src/ui/lib/db", async (orig) => ({
  ...(await orig<typeof import("../../src/ui/lib/db")>()),
  loadDb: async () => ({ base: "" }),
  getBudgetLinesUI: async () => [],
}));
vi.mock("../../src/ui/lib/db-yearly", () => ({
  listBillsUI: async () => [],
  listRaisesUI: async () => [],
  getOccurrencesUI: async () => ({ occurrences: [], notices: [] }),
  chargesForBillUI: async () => [],
  recordBillEventUI: async () => ({}),
  removeBillUI: async () => ({}),
  removeRaiseUI: async () => ({}),
  getHolidayCalendarsUI: async () => [],
  importCalendarUI: async () => ({}),
  removeCalendarUI: async () => ({}),
  setCalendarOnUI: async () => ({}),
}));

import YearlyCostsTab from "../../src/ui/yearly/YearlyCostsTab";

afterEach(cleanup);

describe("copy rows 64-67: Yearly bills", () => {
  test("the three cards keep their titles and carry no description line; the import line is one short sentence", async () => {
    render(<YearlyCostsTab planId={null} />);
    await screen.findByText("Yearly bills");
    expect(screen.getByText("Occasional extras")).toBeTruthy();
    expect(screen.getByText("Holiday calendars")).toBeTruthy();
    expect(document.querySelectorAll('[data-slot="card-description"]').length).toBe(0);
    expect(document.body.textContent).not.toMatch(/planned for in the month they are due/);
    expect(document.body.textContent).not.toMatch(/Which holidays an occasional extra can follow/);
    expect(document.body.textContent).not.toMatch(/Extra money a line needs/);
    expect(screen.getByText("Import a holiday calendar as an .ics file. Only all-day events are read.")).toBeTruthy();
  });
});
