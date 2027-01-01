// tests/domain/history.test.ts -- the words a history line, a day heading and the name line are shown in.
import { expect, test } from "vitest";
import { addedByText, dayHeading, KIND_LABELS, lineText, whoLabel, type HistoryEntry } from "../../src/domain/history";

const H = { youName: "Alex", partnerName: "Sam" };
const e = (over: Partial<HistoryEntry>): HistoryEntry => ({ kind: "budget", verb: "changed", thingId: "x", thingName: "Groceries", said: "Changed the Groceries budget", oldValue: null, newValue: null, ...over });
const at = (y: number, m: number, d: number, h = 9) => new Date(y, m - 1, d, h).toISOString();

test("a line reads as one sentence", () => {
  expect(lineText(e({ oldValue: "$600", newValue: "$650" }))).toBe("Changed the Groceries budget: $600 to $650");
  expect(lineText(e({ newValue: "$650" }))).toBe("Changed the Groceries budget: $650");
  expect(lineText(e({ oldValue: "$600" }))).toBe("Changed the Groceries budget: was $600");
  expect(lineText(e({ oldValue: "$600", newValue: "$600" }))).toBe("Changed the Groceries budget, then put it back to $600");
  expect(lineText(e({}))).toBe("Changed the Groceries budget");
});

test("only a change is worded as put back; anything else shows the value once", () => {
  expect(lineText(e({ verb: "filed", said: "Filed X", oldValue: "Groceries", newValue: "Groceries" }))).toBe("Filed X: Groceries");
});

test("a corrected household name corrects every label", () => {
  expect(whoLabel("partner", H)).toBe("Sam");
  expect(whoLabel("partner", { ...H, partnerName: "Samantha" })).toBe("Samantha");
  expect([whoLabel("me", H), whoLabel("app", H), whoLabel("unknown", H)]).toEqual(["Alex", "Alex", "Not recognized"]);
  expect([whoLabel("partner", null), whoLabel("auto", H), whoLabel("server", H)]).toEqual(["Partner", "Automatic", "On the server"]);
});

test("with no name saved, only this computer is You", () => {
  expect([whoLabel("app", null), whoLabel("me", null)]).toEqual(["You", "Account owner"]);
});

test("the name line words who is not a person as English", () => {
  const now = new Date(2027, 0, 5, 12);
  const words = (who: "server" | "unknown" | "auto") =>
    addedByText({ added: { who, at: at(2027, 1, 2) }, changed: { who, at: at(2027, 1, 3) } }, H, now);
  expect(words("server")).toBe("Added on the server, Jan 2. Last changed on the server, Jan 3.");
  expect(words("unknown")).toBe("Added by someone not recognized, Jan 2. Last changed by someone not recognized, Jan 3.");
  expect(words("auto")).toBe("Added automatically, Jan 2. Last changed automatically, Jan 3.");
});

test("each kind has its label", () => {
  expect(Object.values(KIND_LABELS)).toEqual(["Budget", "Transactions", "What-ifs", "Goals", "Wish List", "Recurring", "Accounts and banks", "Settings"]);
});

test("the day heading says today, yesterday, or the date", () => {
  expect(dayHeading(at(2027, 1, 1, 8), new Date(2027, 0, 1, 23))).toBe("Today");
  expect(dayHeading(at(2026, 12, 31, 23), new Date(2027, 0, 1, 0, 5))).toBe("Yesterday");
  expect(dayHeading(at(2027, 1, 2), new Date(2027, 0, 5, 12))).toBe("Jan 2");
  expect(dayHeading(at(2025, 12, 30), new Date(2027, 0, 5, 12))).toBe("Dec 30, 2025");
});

test("the name line", () => {
  const now = new Date(2027, 0, 5, 12);
  expect(addedByText({ added: { who: "partner", at: at(2026, 12, 31) }, changed: { who: "me", at: at(2027, 1, 2) } }, H, now)).toBe("Added by Sam, Dec 31, 2026. Last changed by Alex, Jan 2.");
  expect(addedByText({ added: null, changed: { who: "me", at: at(2027, 1, 2) } }, H, now)).toBe("Last changed by Alex, Jan 2.");
  expect(addedByText({ added: { who: "me", at: at(2027, 1, 2) }, changed: { who: "me", at: at(2027, 1, 2) } }, H, now)).toBe("Added by Alex, Jan 2.");
  expect(addedByText({ added: { who: "me", at: at(2027, 1, 2) }, changed: null }, { ...H, partnerName: null }, now)).toBeNull();
  expect(addedByText(undefined, H, now)).toBeNull();
});

test("'Added by' stands alone only for the same person on the same day", () => {
  const now = new Date(2027, 0, 5, 12);
  const added = { who: "me" as const, at: at(2027, 1, 2) };
  expect(addedByText({ added, changed: { who: "app", at: at(2027, 1, 2, 17) } }, H, now)).toBe("Added by Alex, Jan 2.");
  expect(addedByText({ added, changed: { who: "partner", at: at(2027, 1, 2, 17) } }, H, now)).toBe("Added by Alex, Jan 2. Last changed by Sam, Jan 2.");
  expect(addedByText({ added, changed: { who: "me", at: at(2027, 1, 3) } }, H, now)).toBe("Added by Alex, Jan 2. Last changed by Alex, Jan 3.");
  expect(addedByText({ added: null, changed: null }, H, now)).toBeNull();
});
