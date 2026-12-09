// demo/write-yearly.ts -- the sample household's yearly costs, written through the app's own service: two
// yearly bills (one every three months), a raise tied to US Thanksgiving Day, and the US national holidays
// switched on. Every name and amount is invented. build-sample-db.ts calls it after the budget exists.
import type { FinanceRepository } from "../server/repositories/financeRepository.js";
import { holidayKey } from "../src/domain/holidays.js";
import { addMonths } from "../src/domain/scenario.js";
import type { NormalizedTxn } from "../src/domain/types.js";
import type { RaiseWhen } from "../src/domain/yearly-costs.js";
import { priceBack } from "./sample-budget.js";

export interface DemoBillInput {
  planningCategory: string; label: string; payeeKey: string; accountId: string | null; amountCents: number; months: string[];
}
export interface DemoRaiseInput { planningCategory: string; label: string; amountCents: number; when: RaiseWhen }

/** The bills' payees are the merchants the demo transactions already use, so the sample's payments match them. */
export const DEMO_YEARLY_BILLS: DemoBillInput[] = [
  { planningCategory: "Auto Insurance", label: "Car insurance", payeeKey: "guardian way auto insurance", accountId: null, amountCents: 120_000, months: ["03"] },
  { planningCategory: "Water", label: "Water and sewer", payeeKey: "hillside water utility", accountId: null, amountCents: 9_000, months: [] },
];

/** The quarterly bill is due this month and every third month back from it, so a sample built any day has paid the earlier ones. */
const quarterly = (today: string) => [0, 3, 6, 9].map((back) => addMonths(today.slice(0, 7), -back).slice(5)).sort();

export const DEMO_RAISE: DemoRaiseInput = {
  planningCategory: "Shopping", label: "Thanksgiving gifts", amountCents: 30_000,
  when: { kind: "holiday", calendarId: "us-national", holidayKey: holidayKey("Thanksgiving Day"), countIn: "start" },
};

/** The months the sample's transactions cover, YYYY-MM, first and last. */
export interface HistoryBounds { firstMonth: string; endMonth: string }

/**
 * Run after LOCALAPPDATA points at the sample folder: the services open the database when called.
 * Payments are written for each due month from January of the history's first year up to
 * `history.endMonth` (default: the 24 months ending with today's month), so every due date lines up
 * with a payment (see the loop below for why that starts before the history). The
 * renter's-insurance payments are not written here: the generated history already holds each one.
 */
export async function writeYearly(
  repo: Pick<FinanceRepository, "upsertTransactions" | "getCategoryMappings" | "setCategoryMapping">,
  accountId: string, today: string, history?: HistoryBounds,
): Promise<void> {
  const water = DEMO_YEARLY_BILLS[1];
  const months = quarterly(today);
  const now = today.slice(0, 7);
  const bounds = history ?? { firstMonth: addMonths(now, -23), endMonth: now };
  const earlierBlockEnds = addMonths(bounds.firstMonth, 12);
  const paid: NormalizedTxn[] = [];
  // Each earlier due month, so every due date lines up with its payment. The app pairs payments with
  // due months from January of the first year it has any transaction, and it pairs a payment with the
  // earliest due month still open: a due month before the history starts, left unpaid, would take the
  // first payment and shift every later one by a quarter. So the first calendar year is paid in full,
  // even where it starts before the history does.
  for (let ym = `${bounds.firstMonth.slice(0, 4)}-01`; ym <= bounds.endMonth; ym = addMonths(ym, 1)) {
    if (ym >= now || !months.includes(ym.slice(5))) continue;
    const cents = ym < earlierBlockEnds ? priceBack(water.amountCents, 1) : water.amountCents;
    paid.push({ sourceTransactionId: `demo-water-${ym}`, accountId, date: `${ym}-12`, amountCents: -cents, sourceCategory: water.planningCategory,
      merchant: "Hillside Water Utility", isTransfer: false, sourceUpdatedAt: null, description: "Hillside Water Utility", memo: "HILLSIDE WATER UTILITY",
      payee: "Hillside Water Utility", mcc: null, pending: false });
  }
  repo.upsertTransactions(paid, "csv");
  if (repo.getCategoryMappings()[water.planningCategory] === undefined) repo.setCategoryMapping(water.planningCategory, water.planningCategory);
  const { holidayService } = await import("../server/services/holidayService.js");
  const { yearlyCostsService } = await import("../server/services/yearlyCostsService.js");
  holidayService().setUsNational(true);
  const service = yearlyCostsService();
  // takeOutOfLine: the budget line already holds each bill's monthly share, so the app reserves it there, never twice.
  for (const bill of DEMO_YEARLY_BILLS) service.addBill({ ...bill, months: bill.months.length ? bill.months : months, takeOutOfLine: true });
  service.addRaise(DEMO_RAISE);
}
