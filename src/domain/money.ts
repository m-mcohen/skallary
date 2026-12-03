export type Cents = number;

/**
 * The only place a dollar amount becomes text. The screens call the helpers below
 * rather than formatting cents themselves (tests/domain/money-funnel.test.ts checks it),
 * so the symbol and the number style are named once, here.
 */
export const CURRENCY_SYMBOL = "$";
export const MONEY_LOCALE = "en-US";

/** What a typed amount may carry besides digits: the symbol, commas and spaces. */
const TYPED_MONEY_EXTRAS = new RegExp(`[${CURRENCY_SYMBOL.replace(/[\\\]^-]/g, "\\$&")},\\s]`, "g");

export function parseDollarsToCents(input: string): Cents {
  const cleaned = input.replace(TYPED_MONEY_EXTRAS, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) throw new Error(`Not a money value: ${input}`);
  const neg = cleaned.startsWith("-");
  const [whole, frac = ""] = cleaned.replace("-", "").split(".");
  const cents = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  return neg ? -cents : cents;
}

export function formatCents(c: Cents): string {
  const neg = c < 0;
  const abs = Math.abs(c);
  const dollars = (abs / 100).toLocaleString(MONEY_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${neg ? "-" : ""}${CURRENCY_SYMBOL}${dollars}`;
}

/**
 * For a box the person edits: "1,234.50", "-1,234.50", no symbol. Exactly formatCents
 * without its symbol, so negative zero reads "0.00".
 */
export function formatCentsNoSymbol(c: Cents): string {
  return formatCents(c).replace(CURRENCY_SYMBOL, "");
}

/**
 * The same text as formatCentsNoSymbol, written as the number's own grouped form, as the
 * loan boxes have always shown it. The one difference: negative zero reads "-0.00".
 */
export function formatCentsAsNumber(c: Cents): string {
  return (c / 100).toLocaleString(MONEY_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** For a box the person edits: "1234.50", two decimals, no commas, no symbol. */
export function formatCentsPlain(c: Cents): string {
  return (c / 100).toFixed(2);
}

/** For a yearly box: "85,000", rounded to the dollar, no symbol. */
export function formatWholeDollarsNoSymbol(c: Cents): string {
  return Math.round(c / 100).toLocaleString(MONEY_LOCALE);
}

/** As short as the number allows: "12.5", "12", no symbol, no trailing zeros. */
export function formatCentsBare(c: Cents): string {
  return String(c / 100);
}

export function sumCents(values: Cents[]): Cents {
  return values.reduce((a, b) => a + b, 0);
}

/** Rounded to the nearest whole dollar -- a figure to plan around, not a ledger entry. */
export function formatWholeDollars(c: Cents): string {
  const dollars = Math.round(c / 100);
  const neg = dollars < 0;
  const abs = Math.abs(dollars).toLocaleString(MONEY_LOCALE);
  return `${neg ? "-" : ""}${CURRENCY_SYMBOL}${abs}`;
}

/**
 * Short, sign first, no cents: an axis label ("-$50K", "$1.3M", "$800"). Audit
 * Full figures with cents were clipped by the axis width, so a
 * below-zero label read "$50,000.00".
 */
export function formatAxisDollars(c: Cents): string {
  const dollars = Math.round(c / 100);
  const sign = dollars < 0 ? "-" : "";
  const abs = Math.abs(dollars);
  if (abs >= 1_000_000) return `${sign}${CURRENCY_SYMBOL}${Number((abs / 1_000_000).toFixed(1))}M`;
  if (abs >= 1000) return `${sign}${CURRENCY_SYMBOL}${abs >= 10_000 ? Math.round(abs / 1000) : Number((abs / 1000).toFixed(1))}K`;
  return `${sign}${CURRENCY_SYMBOL}${abs}`;
}

/**
 * For a box that is read on every keystroke: whatever is typed becomes cents,
 * and anything unreadable (or negative) is 0 rather than an exception. Commas,
 * a dollar sign and spaces are fine. parseDollarsToCents stays the strict one
 * for values that are about to be saved.
 */
export function parseLooseDollarsToCents(input: string): Cents {
  try {
    const cents = parseDollarsToCents(input);
    return cents > 0 ? cents : 0;
  } catch {
    return 0;
  }
}

/**
 * A stored rate (0.035) as the text for a percent box ("3.5"). Plain
 * String(0.035 * 100) gives "3.5000000000000004"; rounding to four decimals
 * first gives back the number that was typed.
 */
export function percentInputValue(rate: number): string {
  return String(Number((rate * 100).toFixed(4)));
}
