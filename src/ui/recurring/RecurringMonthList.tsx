// src/ui/recurring/RecurringMonthList.tsx -- one month's recurring charges, one
// row each: the name (opens its payments), how
// often and on which account, the amount, and when ("In 3 days", "Not charged
// yet, due Oct 3", "Paid Oct 2"). Paid rows are muted and come last.
import { Badge } from "@/components/ui/badge";

import type { ExpectedMonthItem } from "../../domain/expected-charges";
import { formatCents } from "../../domain/money";
import { CADENCE_LABELS } from "../../domain/recurring-choices";
import { shortDate, whenText, type MonthItem, type RecurringMonth } from "../../domain/recurring-month";
import type { RecurringSeries } from "../../domain/recurring";
import { ledgerHref } from "../lib/ledger-link";

/**
 * A charge's figure is a USUAL amount, not a total, so its name opens the
 * payments behind it: every account it was charged on, that merchant key, every
 * date. The ledger lists exactly the payments the detector counted
 * (tests/domain/recurring-ledger.test.ts) and claims no total.
 */
export function SeriesLink({ s, back, className }: { s: RecurringSeries; back: string; className?: string }) {
  return (
    <a
      data-ledger="1"
      href={ledgerHref({
        label: s.label,
        back,
        accountIds: s.accountIds,
        payeeKey: s.key,
        countedAccountsOnly: false,
        view: "series",
      })}
      className={`underline-offset-4 hover:underline ${className ?? ""}`}
    >
      {s.label}
    </a>
  );
}

/** When, for a charge the household expects: "Paid Dec 3", "Not seen yet, due Dec 5", "Due Jan 5". */
export function expectedWhenText(item: ExpectedMonthItem): string {
  if (item.status === "paid") return `Paid ${shortDate(item.date)}`;
  if (item.status === "not-seen") return `Not seen yet, due ${shortDate(item.date)}`;
  return `Due ${shortDate(item.date)}`;
}

type Row = { kind: "series"; item: MonthItem } | { kind: "expected"; item: ExpectedMonthItem };
const paidRow = (r: Row) => r.item.status === "paid";

export default function RecurringMonthList({
  month,
  accountNames,
  asOf,
  back,
  limit,
  expected = [],
}: {
  month: RecurringMonth;
  accountNames: Record<string, string>;
  asOf: string;
  /** Where the payments ledger's Back returns to. */
  back: string;
  limit?: number;
  /** Charges the household expects this month (expected-charges.ts), placed among the others by date. */
  expected?: ExpectedMonthItem[];
}) {
  // Still to come first, then paid, each by date: the order recurringMonth gives, with the expected ones merged in.
  const rows: Row[] = [...month.items.map((item): Row => ({ kind: "series", item })), ...expected.map((item): Row => ({ kind: "expected", item }))];
  const byDate = (a: Row, b: Row) => a.item.date.localeCompare(b.item.date);
  const ordered = expected.length === 0 ? rows : [...rows.filter((r) => !paidRow(r)).sort(byDate), ...rows.filter(paidRow).sort(byDate)];
  const shown = limit == null ? ordered : ordered.slice(0, limit);
  return (
    <ul className="flex flex-col divide-y">
      {shown.map((row) => {
        if (row.kind === "expected") {
          const { item } = row;
          const c = item.charge;
          const paid = item.status === "paid";
          return (
            <li key={`expected|${c.id}|${item.status}`} data-testid={`expected-row-${c.label}`} className={`flex items-center gap-3 py-2 ${paid ? "text-muted-foreground" : ""}`}>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-medium">{c.label}</span>
                  <Badge variant="outline" className="shrink-0">Expected</Badge>
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {CADENCE_LABELS.monthly} &middot; {c.accountId ? accountNames[c.accountId] ?? "Unknown account" : "Any account"}
                </span>
              </div>
              <div className="flex shrink-0 flex-col items-end">
                <span className="font-mono text-sm tabular-nums">{formatCents(item.amountCents)}</span>
                <span className={`text-xs ${item.status === "not-seen" ? "text-destructive" : "text-muted-foreground"}`}>{expectedWhenText(item)}</span>
              </div>
            </li>
          );
        }
        const { item } = row;
        const s = item.series;
        const paid = item.status === "paid";
        return (
          <li
            key={`${s.accountId}|${s.key}|${item.date}|${item.status}`}
            data-testid={`recurring-row-${s.label}`}
            className={`flex items-center gap-3 py-2 ${paid ? "text-muted-foreground" : ""}`}
          >
            <div className="flex min-w-0 flex-1 flex-col">
              <SeriesLink s={s} back={back} className="truncate text-sm font-medium" />
              <span className="truncate text-xs text-muted-foreground">
                {CADENCE_LABELS[s.cadence]} &middot; {accountNames[s.accountId] ?? "Unknown account"}
              </span>
            </div>
            <div className="flex shrink-0 flex-col items-end">
              <span className="font-mono text-sm tabular-nums">{formatCents(item.amountCents)}</span>
              <span className={`text-xs ${item.status === "late" ? "text-destructive" : "text-muted-foreground"}`}>
                {whenText(item, asOf)}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
