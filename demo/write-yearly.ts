// demo/write-yearly.ts -- the sample household's yearly costs, written through the app's own service: two
// yearly bills (one every three months), a raise tied to US Thanksgiving Day, and the US national holidays
// switched on. Every name and amount is invented. build-sample-db.ts calls it after the budget exists; the
// walk-through writes the same bills and payments when its setup finishes (server/services/sampleHistoryService.ts).
import type { FinanceRepository } from "../server/repositories/financeRepository.js";
import { openRepo } from "../server/db/openDb.js";
import { yearlyCostsStore } from "../src/data/yearly-costs.store.js";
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

/** What writing the yearly costs needs of the app's yearly-costs service. */
export type YearlyWriter = { addBill(input: unknown): { id: number; months: string[] }; addRaise(input: unknown): unknown };

/** How the sample's own ledger is written: the payments, and the category mapping for Water. */
export type YearlyRepo = Pick<FinanceRepository, "upsertTransactions" | "getCategoryMappings" | "setCategoryMapping">;

/**
 * Run after LOCALAPPDATA points at the sample folder (the filled build) or inside the app (the walk-through).
 * Payments are written only inside `bounds`, so
 * every due date lines up with a payment and nothing is dated before the history starts. The
 * renter's-insurance payments are not written here: the generated history already holds each one.
 *
 * The app opens each bill's due months from January of the first year it has any transaction, and a
 * payment takes the earliest due month still open. A due month before the history starts would
 * therefore take the first payment and shift every later one. Those due months are marked as
 * handled, with the app's own "ticked" mark dated the day before the history starts: the app then
 * leaves them out of every payment after that day. They are the hidden earlier-year obligations
 * (shown nowhere). The marks themselves appear on no screen, but they change what the screens show
 * on purpose: each payment pairs with its own due month, so paid status and planned amounts are right.
 *
 * The yearly bills, their payments inside the history and the holiday raise, through `service`.
 * `takeOutOfLine`: reserve each bill's monthly share out of the current budget's line. The filled
 * sample's budget already holds those lines; the walk-through's budget is still empty when this runs,
 * so there Set up budget leaves the bills' payments out of each line's suggestion instead.
 */
export function writeYearlyWith(
  repo: YearlyRepo, service: YearlyWriter, accountId: string, today: string, bounds: HistoryBounds, takeOutOfLine: boolean,
): void {
  const water = DEMO_YEARLY_BILLS[1];
  const months = quarterly(today);
  const now = today.slice(0, 7);
  const earlierBlockEnds = addMonths(bounds.firstMonth, 12);
  const paid: NormalizedTxn[] = [];
  // Each earlier due month inside the history, so every due date lines up with its payment.
  for (let ym = bounds.firstMonth; ym <= bounds.endMonth; ym = addMonths(ym, 1)) {
    if (ym >= now || !months.includes(ym.slice(5))) continue;
    const cents = ym < earlierBlockEnds ? priceBack(water.amountCents, 1) : water.amountCents;
    paid.push({ sourceTransactionId: `demo-water-${ym}`, accountId, date: `${ym}-12`, amountCents: -cents, sourceCategory: water.planningCategory,
      merchant: "Hillside Water Utility", isTransfer: false, sourceUpdatedAt: null, description: "Hillside Water Utility", memo: "HILLSIDE WATER UTILITY",
      payee: "Hillside Water Utility", mcc: null, pending: false });
  }
  repo.upsertTransactions(paid, "csv");
  if (repo.getCategoryMappings()[water.planningCategory] === undefined) repo.setCategoryMapping(water.planningCategory, water.planningCategory);
  const store = yearlyCostsStore(openRepo().connection(), () => new Date(Date.UTC(Number(bounds.firstMonth.slice(0, 4)), Number(bounds.firstMonth.slice(5)) - 1, 0, 12)));
  for (const bill of DEMO_YEARLY_BILLS) {
    const added = service.addBill({ ...bill, months: bill.months.length ? bill.months : months, takeOutOfLine });
    for (const mm of added.months) {
      const due = `${bounds.firstMonth.slice(0, 4)}-${mm}`;
      if (due < bounds.firstMonth) store.addEvent({ billId: added.id, obligationYear: Number(due.slice(0, 4)), dueMonth: due, kind: "ticked", sourceTransactionId: null });
    }
  }
  service.addRaise(DEMO_RAISE);
}

/** The filled sample's yearly costs: the US national holidays switched on, then writeYearlyWith with each share taken out of its line. */
export async function writeYearly(repo: YearlyRepo, accountId: string, today: string, history?: HistoryBounds): Promise<void> {
  const now = today.slice(0, 7);
  const bounds = history ?? { firstMonth: addMonths(now, -23), endMonth: now };
  const { holidayService } = await import("../server/services/holidayService.js");
  const { yearlyCostsService } = await import("../server/services/yearlyCostsService.js");
  holidayService().setUsNational(true);
  // takeOutOfLine: the budget line already holds each bill's monthly share, so the app reserves it there, never twice.
  writeYearlyWith(repo, yearlyCostsService(), accountId, today, bounds, true);
}
