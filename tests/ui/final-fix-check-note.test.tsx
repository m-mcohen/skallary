// @vitest-environment jsdom
// tests/ui/final-fix-check-note.test.tsx
//
// Check a salary says why its Left over each month sits below the table's when yearly bills exist.
import { afterEach, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import CheckSalaryBox from "../../src/ui/what-if/CheckSalaryBox";
import { DEFAULT_SALARY_ASSUMPTIONS } from "../../src/domain/salary";
import { whatIfLadder, type WhatIf } from "../../src/domain/what-if";

afterEach(cleanup);
const whatIf: WhatIf = { scenarioId: "w1", salaryGrossAnnualCents: null, salaryFromPeriod: null, changes: [], rows: [] };
const LINES = [{ planId: "p1", planningCategory: "Rent", period: null, amountCents: 200_000 }];
const show = (yearly: number) => {
  const a = { ...DEFAULT_SALARY_ASSUMPTIONS, yearlyBillsAnnualCents: yearly };
  render(<CheckSalaryBox ladder={whatIfLadder(whatIf, LINES as never, [], "2026-11", a)} assumptions={a} initialSalaryCents={null} />);
  fireEvent.change(document.getElementById("wi-check")!, { target: { value: "200,000" } });
};

test("with yearly bills, one short line gives the monthly amount", async () => {
  show(156_000);
  expect((await screen.findByTestId("check-yearly-note")).textContent).toContain("$130.00 a month set aside for yearly bills");
  // The table and the checker can use different salaries, so no exact gap is promised.
  expect((await screen.findByTestId("check-yearly-note")).textContent).not.toMatch(/higher|lower/);
});

test("without yearly bills there is no line", async () => {
  show(0);
  await screen.findByTestId("check-left");
  expect(screen.queryByTestId("check-yearly-note")).toBeNull();
});
