import { expect, test } from "vitest";
import {
  parseDollarsToCents,
  formatCents,
  formatWholeDollars,
  formatAxisDollars,
  sumCents,
  formatCentsNoSymbol,
  formatCentsAsNumber,
  formatCentsPlain,
  formatWholeDollarsNoSymbol,
  formatCentsBare,
  CURRENCY_SYMBOL,
  MONEY_LOCALE,
} from "../../src/domain/money";

test("parseDollarsToCents handles commas and decimals", () => {
  expect(parseDollarsToCents("1,234.56")).toBe(123456);
  expect(parseDollarsToCents("$0.09")).toBe(9);
  expect(parseDollarsToCents("-5")).toBe(-500);
});
test("parseDollarsToCents rejects garbage", () => {
  expect(() => parseDollarsToCents("abc")).toThrow();
});
test("formatCents renders sign and separators", () => {
  expect(formatCents(123456)).toBe("$1,234.56");
  expect(formatCents(-500)).toBe("-$5.00");
});
test("sumCents adds integers exactly", () => {
  expect(sumCents([100, 250, -50])).toBe(300);
});
test("formatWholeDollars rounds to the nearest dollar with separators and a leading minus", () => {
  expect(formatWholeDollars(125_075)).toBe("$1,251");
  expect(formatWholeDollars(19_050_050)).toBe("$190,501");
  expect(formatWholeDollars(-50_000)).toBe("-$500");
});

// Axis labels: short, sign first, no cents. A below-zero label once read "$50,000.00"
// when the axis clipped its minus sign.
test.each([
  [0, "$0"],
  [-40, "$0"],
  [99_900, "$999"],
  [-100_000, "-$1K"],
  [750_000, "$7.5K"],
  [-5_000_000, "-$50K"],
  [125_000_000, "$1.3M"],
])("formatAxisDollars(%i) is %s", (cents, text) => {
  expect(formatAxisDollars(cents)).toBe(text);
});

// The helpers that replaced hand-written formats in the screens. Each must give exactly
// the characters of the expression it replaced, written out here as it was.
const TWO_DIGITS = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
test.each([0, 1, 50, 99, 100, 150, 1250, 123456, 100000000, -1, -50, -150, -123456])(
  "the box and plain-amount helpers give the old text for %i cents",
  (c) => {
    expect(formatCentsNoSymbol(c)).toBe(formatCents(c).replace("$", ""));
    expect(formatCentsNoSymbol(c)).toBe((c / 100).toLocaleString("en-US", TWO_DIGITS));
    expect(formatCentsAsNumber(c)).toBe((c / 100).toLocaleString("en-US", TWO_DIGITS));
    expect(formatCentsPlain(c)).toBe((c / 100).toFixed(2));
    expect(formatWholeDollarsNoSymbol(c)).toBe(Math.round(c / 100).toLocaleString("en-US"));
    expect(formatCentsBare(c)).toBe(String(c / 100));
  },
);

test("the helpers give the old text for literal amounts", () => {
  expect(formatCentsNoSymbol(123456)).toBe("1,234.56");
  expect(formatCentsPlain(123456)).toBe("1234.56");
  expect(formatWholeDollarsNoSymbol(8500000)).toBe("85,000");
  expect(formatCentsBare(1250)).toBe("12.5");
  expect(formatCentsBare(1200)).toBe("12");
  expect(formatWholeDollarsNoSymbol(-50)).toBe("-0");
});

// The two old "no dollar sign" expressions differ only at negative zero: the one built on
// formatCents drops the minus, the plain toLocaleString keeps it. Each keeps its own helper.
test("negative zero keeps the text each old expression gave it", () => {
  expect(formatCentsNoSymbol(-0)).toBe(formatCents(-0).replace("$", ""));
  expect(formatCentsNoSymbol(-0)).toBe("0.00");
  expect(formatCentsAsNumber(-0)).toBe((-0 / 100).toLocaleString("en-US", TWO_DIGITS));
  expect(formatCentsAsNumber(-0)).toBe("-0.00");
  expect(formatCentsPlain(-0)).toBe((-0 / 100).toFixed(2));
  expect(formatWholeDollarsNoSymbol(-0)).toBe(Math.round(-0 / 100).toLocaleString("en-US"));
  expect(formatCentsBare(-0)).toBe(String(-0 / 100));
});

test("a typed amount may still carry the symbol, commas and spaces, and nothing else", () => {
  expect(parseDollarsToCents(" $ 1,234.50 ")).toBe(123450);
  expect(parseDollarsToCents("-$5")).toBe(-500);
  expect(() => parseDollarsToCents("1^2")).toThrow();
  expect(() => parseDollarsToCents("1-2")).toThrow();
  expect(() => parseDollarsToCents("\\5")).toThrow();
});

test("the symbol and locale are named once", () => {
  expect(CURRENCY_SYMBOL).toBe("$");
  expect(MONEY_LOCALE).toBe("en-US");
});
