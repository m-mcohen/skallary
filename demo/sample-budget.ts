// demo/sample-budget.ts
//
// The sample household's every-month budget amounts and the yearly price step the sample's history
// drifts by. Plain data and arithmetic only, so the setup service can use it without loading the
// household generator. Every amount is invented.

/** The sample's account ids (demo/household.ts builds the accounts; the walk-through's finish needs the checking id). */
export const ACCOUNT_IDS = {
  checking: "demo-checking",
  savings: "demo-savings",
  alexCard: "demo-card-alex",
  samCard: "demo-card-sam",
  brokerage: "demo-brokerage",
  retirement: "demo-retirement",
} as const;

/** Prices rise this much from one twelve-month block to the next (older block prices are the newer ones divided by it). */
export const PRICE_STEP = 1.03;
/** Rounds a price in cents to the nearest 50 cents. */
const to50 = (cents: number) => Math.round(cents / 50) * 50;
/** An amount as it was `blocks` years ago: lowered by the yearly price step, in 50-cent steps. */
export function priceBack(cents: number, blocks: number): number {
  return blocks <= 0 ? cents : to50(cents / PRICE_STEP ** blocks);
}

/** Every-month amounts, cents, for the budget year. */
export const SAMPLE_BUDGET: [string, number][] = [
  ["Rent", 210_000],
  ["Child Care", 90_000],
  ["Groceries", 65_000],
  ["Gasoline", 10_000],
  ["Utilities", 12_500],
  ["Water", 3_000],
  ["Internet & Cable", 7_000],
  ["Phone", 8_500],
  ["Entertainment & Recreation", 4_000],
  ["Restaurants & Bars", 13_000],
  ["Coffee Shops", 3_000],
  ["Shopping", 7_000],
  ["Medical", 2_000],
  ["Auto Insurance", 10_000],
  ["Renter's Insurance", 1_500],
  ["Memberships", 500],
  ["Charity", 15_000],
];

