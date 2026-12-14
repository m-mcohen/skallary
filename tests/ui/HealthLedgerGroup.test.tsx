// @vitest-environment jsdom
// tests/ui/HealthLedgerGroup.test.tsx -- the HSA's ledger lines, in the screen's words, from the
// Task 7 ledger figures. Values invented.
import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import HealthLedgerGroup from "../../src/ui/budget/HealthLedgerGroup";
import type { HealthLedger } from "../../src/domain/pots/health-pot";

afterEach(cleanup);

const BASE: HealthLedger = {
  year: 2026, depositsCents: 45000, limitCents: 400000, limitConfirmed: true, limitCarriedFrom: null,
  roomCents: 355000, overCents: 0, since: "2026-01-01", medicalCents: 6000, paidBackCents: 1500, paidStraightCents: 2500,
  notYetPaidBackCents: 4500, account: { id: "hsa", name: "Toy Health Savings" }, balanceCents: 123400, balanceDate: "2026-06-29",
};
const valueOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent ?? "";

test("the eight lines read the ledger's figures", () => {
  render(<HealthLedgerGroup ledger={BASE} name="HSA" today="2026-06-30" />);
  expect(valueOf("In the HSA now")).toMatch(/^\$1,234\.00 as of /);
  expect(valueOf("Put in this year")).toBe("$450.00");
  expect(valueOf("Your limit for 2026")).toBe("$4,000.00");
  expect(valueOf("Room left")).toBe("$3,550.00");
  expect(valueOf("Medical spending since January 2026")).toBe("$60.00");
  expect(valueOf("Paid back to you")).toBe("$15.00");
  expect(valueOf("Not yet paid back")).toBe("$45.00");
  expect(valueOf("Paid straight from the HSA")).toBe("$25.00");
});

test("no balance from the bank: said so, with no figure", () => {
  render(<HealthLedgerGroup ledger={{ ...BASE, balanceCents: null, balanceDate: null }} name="HSA" />);
  expect(valueOf("In the HSA now")).toBe("No balance from the bank yet.");
});

test("no account picked: asks for one", () => {
  render(<HealthLedgerGroup ledger={{ ...BASE, account: null, balanceCents: null, balanceDate: null }} name="HSA" />);
  expect(valueOf("In the HSA now")).toBe("Choose the HSA's account in Settings to see its balance.");
});

test("over the limit: the warning, and no room line", () => {
  render(<HealthLedgerGroup ledger={{ ...BASE, limitCents: 40000, roomCents: 0, overCents: 5000 }} name="HSA" />);
  expect(screen.getByText("Deposits this year are $50.00 over your limit of $400.00.")).toBeTruthy();
  expect(screen.queryByText("Room left")).toBeNull();
  expect(valueOf("Over your limit")).toBe("$50.00");
});

test("no limit: the prompt, and no room line", () => {
  render(<HealthLedgerGroup ledger={{ ...BASE, limitCents: null, roomCents: null, overCents: null }} name="HSA" />);
  expect(screen.getByText("Type your limit for 2026 to see how much room is left.")).toBeTruthy();
  expect(screen.queryByText("Room left")).toBeNull();
});

test("paid back ahead reads as a positive figure", () => {
  render(<HealthLedgerGroup ledger={{ ...BASE, paidBackCents: 10500, notYetPaidBackCents: -4500 }} name="HSA" />);
  expect(valueOf("Paid back to you")).toBe("$105.00");
  expect(valueOf("Paid back ahead")).toBe("$45.00");
  expect(screen.queryByText("Not yet paid back")).toBeNull();
});
