// src/ui/reports/LineMerchants.tsx -- Reports, Spending: one budget line opened to the merchants that
// make it up, for the same dates. It is the Spending panel narrowed to that line and grouped by
// merchant (CategoryPanel with byMerchant and spendingView), so every figure is a merchant's part of
// the line and opens the ledger behind it, and each merchant's name opens its page. "All
// transactions" opens the line's ledger for the same dates; Back returns to every line, with the
// chosen lines and the grouping as they were (this view never changes them).
//
// App-specific business UI wired to the user's data, so no registry search: it reuses CategoryPanel
// and the app's Button, as Back to the whole period does.
import { Button } from "@/components/ui/button";

import { customPeriod, type Period } from "../../domain/period";
import type { DateRange, ReportEntry } from "../../domain/report-view";
import { ledgerHref } from "../lib/ledger-link";
import CategoryPanel from "./CategoryPanel";
import type { Drill } from "./ReportChart";
import type { ActiveComparison } from "./shared";

export interface LineMerchantsProps {
  line: string;
  /** Every counted spending entry; the panel keeps only this line's. */
  entries: ReportEntry[];
  range: DateRange | null;
  period: Period;
  today: string;
  /** Where ledgers and merchant pages come back to: this view. */
  back: string;
  /** Back to every line. */
  closeHref: string;
  comparison: ActiveComparison | null;
  caption: string | null;
  merchantLink: (name: string, shown: Period) => string;
  drill: Drill | null;
  onDrill: (next: Drill | null) => void;
}

export default function LineMerchants({ line, entries, range, period, today, back, closeHref, comparison, caption, merchantLink, drill, onDrill }: LineMerchantsProps) {
  const shown = drill ? customPeriod(drill.from, drill.to) : period;
  const allTransactions = ledgerHref({ label: line, back, kind: "expense", categories: [line], from: shown.from, to: shown.to });
  return (
    <div data-testid="line-merchants" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="outline" size="sm" onClick={() => (window.location.hash = closeHref)}>
          Back to every line
        </Button>
        <h2 className="text-base font-medium">{line}, by merchant</h2>
        <a data-ledger="1" data-testid="line-all-transactions" href={allTransactions} className="text-sm text-primary underline-offset-4 hover:underline">
          All transactions
        </a>
      </div>
      <p className="text-sm text-muted-foreground">
        Each merchant's amount is its part of {line}, and its share is of all purchases in {line}. A merchant's name opens its page; an amount opens
        the transactions behind it.
      </p>
      <CategoryPanel
        kind="expense"
        entries={entries}
        range={range}
        period={period}
        today={today}
        back={back}
        comparison={comparison}
        caption={caption}
        chosen={[line]}
        options={[]}
        group="merchant"
        merchantLink={merchantLink}
        drill={drill}
        onDrill={onDrill}
      />
    </div>
  );
}
