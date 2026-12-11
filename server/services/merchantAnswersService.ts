// server/services/merchantAnswersService.ts -- read-only answers for skl merchants and skl
// transactions: GET /api/merchant-spending and GET /api/transaction-list. Each reads exactly what
// the Reports screen's reload reads, from the same services its routes use, prepares the rows the
// same way and lets the shared domain code (merchant-report.ts, report-view.ts) do the figuring,
// so the commands and the screen agree. Nothing here writes.
import * as readService from "./readService.js";
import * as connectorService from "./connectorService.js";
import { healthInputOnRead } from "./healthAccounts.js";
import { prepareTransactions } from "../../src/domain/pipeline.js";
import { localDateIso } from "../../src/domain/period.js";
import { merchantOf, renameMap } from "../../src/domain/merchants.js";
import { reportRows } from "../../src/domain/report-view.js";
import {
  answerRange, buildMerchantsReport, buildTransactionsList, limitFrom,
  type MerchantsReport, type PeriodQuery, type TransactionsList,
} from "../../src/domain/merchant-report.js";
import type { NormalizedTxn } from "../../src/domain/types.js";

/** A query value that is present and not blank; anything else counts as not given. */
function given(value: unknown): string | undefined {
  const one = Array.isArray(value) ? value[0] : value;
  if (typeof one !== "string") return undefined;
  const text = one.trim();
  return text === "" ? undefined : text;
}

function periodOf(query: Record<string, unknown>): PeriodQuery {
  return { month: given(query.month), year: given(query.year), from: given(query.from), to: given(query.to) };
}

/** What the Reports screen reads and how it prepares it, plus the spending rows it ranks. */
function reportInputs() {
  const accounts = readService.getAccounts();
  const mapping = readService.getCategoryMappings();
  const prepared = prepareTransactions(readService.getTransactions(), {
    rules: connectorService.getRules(),
    adjustments: readService.getTransactionAdjustments(),
    accounts,
    mapping,
    health: healthInputOnRead(),
  });
  const renames = renameMap(readService.listMerchantRenames(), { zelleByMemo: readService.getZelleMemoNames() });
  const nameOf = (t: NormalizedTxn) => merchantOf(t, renames);
  return {
    accounts, prepared, nameOf,
    rows: reportRows(prepared, accounts, mapping, "expense", nameOf),
    // Every shown name, any date and any kind: a merchant with no spending in the period is an empty answer.
    allNames: prepared.map(nameOf),
  };
}

export function merchantsReport(query: Record<string, unknown>, now: () => Date = () => new Date()): MerchantsReport {
  const today = localDateIso(now());
  const range = answerRange(periodOf(query), "year", today);
  const { rows, allNames } = reportInputs();
  return buildMerchantsReport({ rows, allNames, range, today, line: given(query.line) ?? null, merchant: given(query.merchant) ?? null });
}

export function transactionsList(query: Record<string, unknown>, now: () => Date = () => new Date()): TransactionsList {
  const today = localDateIso(now());
  const range = answerRange(periodOf(query), "month", today);
  const limit = limitFrom(given(query.limit));
  const { rows, allNames, prepared, nameOf, accounts } = reportInputs();
  return buildTransactionsList({ rows, allNames, prepared, nameOf, accounts, range, today, limit, line: given(query.line) ?? null, merchant: given(query.merchant) ?? null });
}
