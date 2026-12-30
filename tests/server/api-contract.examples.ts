// Invented, populated examples for fields that the main household may leave null.
// Each example is checked against the field's own application type by TypeScript.
import type { Account, NormalizedTxn } from "../../src/domain/types.js";
import type { CategorizationLogEntry } from "../../src/domain/categorizations.js";
import type { RecurringChoice } from "../../src/domain/recurring-choices.js";
import type { WhatIf, WhatIfChange, LoanInputs } from "../../src/domain/what-if.js";
import type { SalaryAssumptions } from "../../src/domain/salary.js";
import type { BudgetNote, SnapshotHistoryEntry, DataQualityFlag } from "../../src/domain/notes-types.js";
import type { Goal, WishlistItem, BudgetChange, RunwayResult } from "../../src/domain/plan-types.js";
import type { CategorizationRule } from "../../src/domain/rules.js";
import type { TransactionAdjustment } from "../../src/domain/adjustments.js";
import type { HolidayCalendar } from "../../src/domain/holidays.js";
import type { CharityPot } from "../../src/domain/charity-pot.js";
import type { SeedStatus } from "../../server/services/settingsService.js";
import type { LaunchBrowser, StarterFiling } from "../../src/domain/setup-progress.js";
import type { MaaserMark } from "../../src/domain/maaser-marks.js";
import type { BankFeed } from "../../server/feeds/bankFeed.js";
import type { Scenario } from "../../src/domain/scenario.js";
import type { forecastReport } from "../../server/services/answersService.js";
import type { SpendingReport } from "../../src/domain/spending-report.js";
import type { MerchantsReport, TransactionsList } from "../../src/domain/merchant-report.js";
import type { ReviewFiled, ReviewRow } from "../../src/domain/review.js";
import type { BackupStatus } from "../../server/services/backupService.js";
import type { PackSummary } from "../../server/services/packService.js";
import type { CharityLineStop, CharityStillPlanned } from "../../src/domain/charity-line.js";
import type { HealthLedger } from "../../src/domain/pots/health-pot.js";
import type { HealthPotState } from "../../server/services/potService.js";
import { shapeOf, type Shape } from "../../server/api/contract.js";

const example = <T>(value: NonNullable<T>): NonNullable<T> => value;
const recurring: RecurringChoice = { payeeKey: "invented", accountId: "invented", choice: "recurring", cadence: "monthly", label: "Invented", createdAt: "2026-12-01", amountCents: 100 };
const loan: LoanInputs = { priceCents: 10000, downPaymentCents: 1000, annualRate: 0.05, years: 3, propertyTaxYearCents: 100, insuranceYearCents: 100 };
export const nullableExamples: Record<string, unknown> = {
  type: example<Account["type"]>("Invented"),
  balanceCents: example<Account["balanceCents"]>(100),
  availableBalanceCents: example<Account["availableBalanceCents"]>(100),
  balanceDate: example<Account["balanceDate"]>("Invented"),
  savingsDestination: example<Account["savingsDestination"]>("Invented"),
  ruleId: example<CategorizationLogEntry["ruleId"]>(100),
  adjustmentId: example<CategorizationLogEntry["adjustmentId"]>(100),
  recurringPayeeKey: example<CategorizationLogEntry["recurringPayeeKey"]>("Invented"),
  recurringAccountId: example<CategorizationLogEntry["recurringAccountId"]>("Invented"),
  undoneAt: example<CategorizationLogEntry["undoneAt"]>("Invented"),
  runwayMonths: example<RunwayResult["runwayMonths"]>(100),
  crossZeroPeriod: example<RunwayResult["crossZeroPeriod"]>("Invented"),
  targetDate: example<Goal["targetDate"]>("Invented"),
  archivedAt: example<Goal["archivedAt"]>("Invented"),
  ongoingStartedPeriod: example<Goal["ongoingStartedPeriod"]>("Invented"),
  ongoingBudgetLine: example<Goal["ongoingBudgetLine"]>("Invented"),
  completedAt: example<Goal["completedAt"]>("Invented"),
  importedAt: example<HolidayCalendar["importedAt"]>("Invented"),
  coversThrough: example<HolidayCalendar["coversThrough"]>("Invented"),
  goalId: example<BudgetChange["goalId"]>("Invented"),
  status: example<BudgetNote["status"]>("Invented"),
  monthlyCents: example<BudgetNote["monthlyCents"]>(100),
  detail: example<DataQualityFlag["detail"]>("Invented"),
  resolution: example<DataQualityFlag["resolution"]>("Invented"),
  salaryGrossAnnualCents: example<WhatIf["salaryGrossAnnualCents"]>(100),
  salaryFromPeriod: example<WhatIf["salaryFromPeriod"]>("Invented"),
  memoContains: example<CategorizationRule["memoContains"]>("Invented"),
  descriptionContains: example<CategorizationRule["descriptionContains"]>("Invented"),
  mcc: example<CategorizationRule["mcc"]>("Invented"),
  accountId: example<CategorizationRule["accountId"]>("Invented"),
  amountCents: example<CategorizationRule["amountCents"]>(100),
  amountMinCents: example<CategorizationRule["amountMinCents"]>(100),
  amountMaxCents: example<CategorizationRule["amountMaxCents"]>(100),
  matchCategory: example<TransactionAdjustment["matchCategory"]>("Invented"),
  matchAmountCents: example<TransactionAdjustment["matchAmountCents"]>(100),
  fixedCents: example<CharityPot["fixedCents"]>(100),
  fixedFrom: example<CharityPot["fixedFrom"]>("Invented"),
  profile: example<LaunchBrowser["profile"]>("Invented"),
  windowMonths: example<SeedStatus["windowMonths"]>(100),
  sourceCategory: example<NormalizedTxn["sourceCategory"]>("Invented"),
  sourceUpdatedAt: example<NormalizedTxn["sourceUpdatedAt"]>("Invented"),
  lastMadeAt: example<BackupStatus["lastMadeAt"]>("Invented"),
  planningCategory: example<WishlistItem["planningCategory"]>("Groceries"),
  countedCents: example<MaaserMark["countedCents"]>(100),
  lastSyncedAt: example<ReturnType<BankFeed["state"]>["lastSyncedAt"]>("2026-12-01"), earliestBackfilled: example<ReturnType<BankFeed["state"]>["earliestBackfilled"]>("2026-01-01"),
  period: example<Scenario["expenseDeltas"][number]["period"]>("2026-12"), untilPeriod: example<WhatIfChange["untilPeriod"]>("2027-12"), note: example<SnapshotHistoryEntry["note"]>("Invented"),
  budgetCents: example<SpendingReport["lines"][number]["budgetCents"]>(100), differenceCents: example<SpendingReport["lines"][number]["differenceCents"]>(100),
  line: example<MerchantsReport["line"]>("Groceries"), merchant: example<TransactionsList["merchant"]>("Invented shop"),
  refundsCents: example<MerchantsReport["refundsCents"]>(-100),
  likelyCategory: example<ReviewRow["likelyCategory"]>("Groceries"), filingId: example<ReviewFiled["rows"][number]["filingId"]>(100),
  // A field name shared with other routes gets its own example here, keyed by route and field.
  "GET /merchant-spending detail": example<MerchantsReport["detail"]>({ merchant: "Invented shop", months: [{ month: "2026-03", spentCents: 100 }], purchasesCents: 100, refundsCents: 0, spentCents: 100, charges: 1 }),
  filing: example<StarterFiling>("categories-only"),
  problem: example<PackSummary["problem"]>("Invented reason the pack file cannot be used"),
  whatIf: example<ReturnType<typeof forecastReport>["whatIf"]>({ id: "invented", name: "Invented" }),
  emptyBudgetPot: example<ReturnType<typeof forecastReport>["emptyBudgetPot"]>({ name: "Invented", cents: 100, fromPeriod: "2027-01" }),
  emptyBudgetWhatIf: example<ReturnType<typeof forecastReport>["emptyBudgetWhatIf"]>({ name: "Invented", cents: 100, fromPeriod: "2027-01" }),
  goals: example<CharityStillPlanned["goals"]>({ cents: 100, fromMonth: "2027-01" }),
  stop: example<CharityLineStop | null>({ cents: 100, centsFrom: "2027-01", fromMonth: "2027-01", years: [{ planId: "invented", fromMonth: "2027-01", wholeYear: true, clearMonths: ["2027-02"] }], after: { goals: { cents: 100, fromMonth: "2027-01" }, bigMonths: 0 }, token: "invented" }),
  loan, priorRecurringChoice: recurring, writtenRecurringChoice: recurring,
  firmTaxes: example<SalaryAssumptions["firmTaxes"]>({ federalAnnualCents: 100, payrollAnnualCents: 100, otherAnnualCents: 100 }),
  paycheck: example<SalaryAssumptions["paycheck"]>({ federalCents: 100, payrollCents: 100, premiumCents: 100, otherTaxesCents: 100 }),
  additionalSalary: example<SalaryAssumptions["additionalSalary"]>({ kind: "w2", grossAnnualCents: 10000, fromPeriod: "2026-12" }),
  accountProblem: example<HealthPotState["accountProblem"]>("Invented reason the account cannot be the HSA's"),
  limitCarriedFrom: example<HealthLedger["limitCarriedFrom"]>(2025),
  pot: example<HealthPotState["pot"]>({ on: true, name: "HSA", startMonth: "2026-01", categories: ["Medical"] }),
  "GET /pots/hsa/ledger limitCents": example<HealthLedger["limitCents"]>(400000),
  "GET /pots/hsa/ledger roomCents": example<HealthLedger["roomCents"]>(100),
  "GET /pots/hsa/ledger overCents": example<HealthLedger["overCents"]>(0),
  "GET /pots/hsa/ledger account": example<HealthLedger["account"]>({ id: "invented", name: "Invented" }),
  copyStatus: { day: "2026-12-01" } satisfies Omit<NonNullable<BackupStatus["copyStatus"]>, "folder" | "error">,
};

/** Optional fields keep their type when present, without requiring older records to have them. */
export function nullableExampleShape(field: string): Shape {
  const shape = shapeOf(nullableExamples[field]);
  if (field === "additionalSalary") return { oneOf: [shape, shapeOf(example<SalaryAssumptions["additionalSalary"]>({ kind: "monthly", monthlyCents: 100, fromPeriod: "2026-12" }))] };
  if (typeof shape !== "string" && "object" in shape) {
    const nullableNumbers = field === "firmTaxes" ? ["federalAnnualCents", "payrollAnnualCents", "otherAnnualCents"] : field === "paycheck" ? ["federalCents", "payrollCents", "premiumCents", "otherTaxesCents"] : field.endsWith("RecurringChoice") ? ["amountCents"] : [];
    for (const key of nullableNumbers) shape.object[key] = { nullable: "number" };
    if (field.endsWith("RecurringChoice")) shape.object.cadence = { nullable: "string" };
    const optional = field === "loan" ? ["propertyTaxYearCents", "insuranceYearCents"] : field === "firmTaxes" ? ["otherAnnualCents"] : field === "paycheck" ? ["otherTaxesCents"] : field.endsWith("RecurringChoice") ? ["amountCents"] : [];
    if (optional.length) shape.optional = optional;
  }
  return shape;
}

// These lists may legitimately have no entries even in a populated response.
const emptyStringLists = new Set(["notCovered", "matchedTxnIds", "candidateTxnIds", "clearMonths", "earlierAccountIds"]);
// Fields the populated household answers with a value that may also be null (GET /charity-line's stop, null once there is nothing to stop).
const nullableWhenPopulated = new Set(["stop"]);
// POST /review/file in a dry run: no filing id yet, and no rules without makeRule.
const reviewDryRun: Record<string, Shape> = { filingId: { nullable: "number" } };
export function declaredShape(shape: Shape, field = "", route = ""): Shape {
  if (nullableWhenPopulated.has(field) && shape !== "null") return { nullable: declaredShape(shape, "", route) };
  if (route === "POST /review/file" && field in reviewDryRun) return reviewDryRun[field];
  if (shape === "null" && field) {
    const key = `${route} ${field}` in nullableExamples ? `${route} ${field}` : field;
    if (!(key in nullableExamples)) throw new Error(`Provide a typed non-null example for ${field}.`);
    return { nullable: nullableExampleShape(key) };
  }
  if (typeof shape === "string") return shape;
  if ("array" in shape) {
    if (emptyStringLists.has(field)) return { array: "string", allowEmpty: true };
    return shape.array === "empty" ? shape : { array: declaredShape(shape.array, field, route) };
  }
  if ("object" in shape) return { object: Object.fromEntries(Object.entries(shape.object).map(([key, value]) => [key, declaredShape(value, key, route)])) };
  if ("oneOf" in shape) return { oneOf: shape.oneOf.map(value => declaredShape(value, field, route)) };
  return shape;
}
