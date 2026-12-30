// tests/help/hsa-help.test.ts -- the HSA's help: where it is set up, the sentences the design
// requires word for word, and plain words throughout.
import { expect, test } from "vitest";
import { SHORT_HELP } from "../../src/help/screens/short";
import { GLOSSARY } from "../../src/help/glossary";

const salary = SHORT_HELP.find((s) => s.key === "settings.salary")!;
const text = JSON.stringify(salary);
const term = GLOSSARY.find((t) => t.id === "hsa")!;

test("Settings, Salary explains the HSA, and the glossary defines it", () => {
  expect(salary.howTo!.some((h) => h.title === "Your HSA")).toBe(true);
  expect(term.term).toBe("HSA");
  expect(SHORT_HELP.some((s) => s.termIds.includes("hsa"))).toBe(true);
});

test("the required sentences are there word for word", () => {
  for (const sentence of [
    "Your paycheck benefit and the deposits into your HSA are the same money seen twice: once leaving your pay, and once arriving in the account. Skallary counts it once, as money set aside.",
    "Payments from your giving account are never counted for the HSA, even while the charity pot is switched off.",
    "Medical spending counts only on accounts that count toward your spending.",
    "A payment made straight from the HSA that is filed under Investing, Retirement or an income category shows as Uncategorized spending until you file it under a spending category.",
  ]) expect(text).toContain(sentence);
  expect(text).toMatch(/moved between two HSA accounts, and interest earned inside the HSA, do not use up the limit/);
});

test("no maaser and no em dash in the HSA's words", () => {
  const words = JSON.stringify([salary.howTo!.find((h) => h.title === "Your HSA"), salary.limits!.filter((l) => /HSA/.test(l)), term]);
  expect(words.toLowerCase()).not.toContain("maaser");
  expect(words).not.toMatch(/[—–]/);
});
