// server/services/spendingService.ts -- GET /api/spending, for `skl spending`. It reads exactly
// what the Budget screen reads (useBudgetData.ts) from the same services its routes use, prepares
// the rows the same way, and lets the shared domain code do the figuring, so the command and
// the Year view agree. Read-only; only the totals leave the server, never the transactions.
import * as readService from "./readService.js";
import { budgetChangeService } from "./budgetChangeService.js";
import { prepareForRollup } from "../../src/domain/pipeline.js";
import { healthInputOnRead } from "./healthAccounts.js";
import { localDateIso } from "../../src/domain/period.js";
import { DEFAULT_SALARY_ASSUMPTIONS, type SalaryAssumptions } from "../../src/domain/salary.js";
import { buildSpendingReport, SpendingRefused, type SpendingReport } from "../../src/domain/spending-report.js";

export { SpendingRefused };

export function spendingReport(query: { year?: unknown; line?: unknown; plan?: unknown }, now: () => Date = () => new Date()): SpendingReport {
  const today = localDateIso(now());
  const year = query.year === undefined || query.year === "" ? today.slice(0, 4) : String(query.year);
  if (!/^\d{4}$/.test(year)) throw new SpendingRefused("Give the year as four digits, such as 2026.");
  const line = typeof query.line === "string" && query.line.trim() ? query.line : null;

  // The screen's reads: GET /transactions (rules and the transfer matcher applied), /accounts
  // (the partner's accounts counted or not, per Settings), /category-mappings and
  // /transaction-adjustments; then the remaining preparation, as useBudgetData does.
  const accounts = readService.getAccounts();
  const mapping = readService.getCategoryMappings();
  const prepared = prepareForRollup(readService.getTransactions(), readService.getTransactionAdjustments(), accounts, mapping, healthInputOnRead());
  // The Year tab's year picker names each budget year by the year it starts in. When two start
  // in the same year, the screen shows whichever is picked, so the command never guesses.
  const inYear = readService.listPlans().filter((p) => p.startDate.slice(0, 4) === year);
  const named = (names: typeof inYear) => names.map((p) => `"${p.name}"`).join(", ");
  const wanted = typeof query.plan === "string" && query.plan.trim() ? query.plan.trim().toLowerCase() : null;
  let plan: (typeof inYear)[number] | null = inYear[0] ?? null;
  if (wanted) {
    plan = inYear.find((p) => p.name.toLowerCase() === wanted || p.id.toLowerCase() === wanted) ?? null;
    if (!plan) throw new SpendingRefused(`No budget year named "${String(query.plan).trim()}" starts in ${year}.${inYear.length ? ` The ones that do: ${named(inYear)}.` : ""}`);
  } else if (inYear.length > 1) {
    throw new SpendingRefused(`Two or more budget years start in ${year}: ${named(inYear)}. Choose one with --plan "<name>".`);
  }
  let salary: SalaryAssumptions;
  try {
    salary = readService.getSalarySettings();
  } catch {
    salary = DEFAULT_SALARY_ASSUMPTIONS;
  }
  const extras = plan ? budgetChangeService(now).extras(plan.id) : { changes: [], bigMonths: [], notes: [], yearlyTxnIds: [] };
  return buildSpendingReport({
    prepared,
    accounts,
    mapping,
    lines: plan ? readService.getBudgetLines(plan.id) : [],
    ...extras,
    settings: readService.getCategorySettings(),
    salary,
    plan,
    year,
    today,
    line,
  });
}
