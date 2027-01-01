// src/ui/dashboard/PeriodComparisonCard.tsx -- "Compare periods": any two of seven ranges side by
// side as monthly averages (spending, income, left over), with the difference. Spending opens, with
// the arrow beside it, to every spending line underneath it. Display only: every figure comes from src/domain/period-comparison.ts, read on
// today whatever month the Dashboard shows, from the budget of record's rows (never a what-if).
//
// App-specific business UI wired to the user's data, so no registry search: it is built from the
// app's installed Card, Select and Table, laid out like IncomeCard; the arrow and the indented lines
// follow the Other row on Reports (CategoryPanel).
import { ChevronRightIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import type { MonthSource } from "../../domain/dashboard-month";
import { formatCents } from "../../domain/money";
import { formatMonthShort } from "../../domain/period";
import { buildPeriodComparison, COMPARISON_RANGES, type ComparisonPeriod, type ComparisonRangeId } from "../../domain/period-comparison";

const labelOf = (id: ComparisonRangeId) => COMPARISON_RANGES.find((r) => r.id === id)!.label;
const signed = (cents: number) => (cents > 0 ? `+${formatCents(cents)}` : formatCents(cents));

function RangePicker({ label, value, onChange }: { label: string; value: ComparisonRangeId; onChange: (id: ComparisonRangeId) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as ComparisonRangeId)} items={COMPARISON_RANGES.map((r) => ({ value: r.id, label: r.label }))}>
      <SelectTrigger aria-label={label} className="w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {COMPARISON_RANGES.map((r) => (
          <SelectItem key={r.id} value={r.id}>
            {r.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The dates a side counts, and why they may be shorter than its name says. */
function datesWords(period: ComparisonPeriod, other: ComparisonPeriod): string {
  if (period.months === 0) return "No months in your records yet.";
  let words = period.soFar ? `${period.dates}, so far` : period.dates;
  if (period.sameDaysThrough !== null) words += `: the same days as ${labelOf(other.id).toLowerCase()} so far`;
  if (period.sameMonths) words += `: the same months as ${labelOf(other.id).toLowerCase()}`;
  if (period.notAveraged !== null) words += `. ${formatMonthShort(period.notAveraged)} is not over, so it is not in the average`;
  if (period.shortened) words += `. Only the ${period.months === 1 ? "month" : `${period.months} months`} in your records`;
  return `${words}.`;
}

export default function PeriodComparisonCard({ source }: { source: MonthSource }) {
  const [left, setLeft] = useState<ComparisonRangeId>("last-3");
  const [right, setRight] = useState<ComparisonRangeId>("last-12");
  const [linesOpen, setLinesOpen] = useState(false);
  const c = useMemo(() => buildPeriodComparison(source, left, right), [source, left, right]);
  const figures = (l: number, r: number, d: number) => (
    <>
      <TableCell className="text-right font-mono tabular-nums">{formatCents(l)}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">{formatCents(r)}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">{signed(d)}</TableCell>
    </>
  );
  return (
    <Card aria-label="Compare periods" foldId="dash-compare-periods">
      <CardHeader>
        <CardTitle className="text-base">Compare periods</CardTitle>
        <CardDescription>
          Two stretches of your history side by side, as a month on average. It shows what happened, read on today, so a what-if never changes it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <RangePicker label="First period" value={left} onChange={setLeft} />
            <p data-testid="compare-dates-first" className="text-xs text-muted-foreground">
              {datesWords(c.left.period, c.right.period)}
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <RangePicker label="Second period" value={right} onChange={setRight} />
            <p data-testid="compare-dates-second" className="text-xs text-muted-foreground">
              {datesWords(c.right.period, c.left.period)}
            </p>
          </div>
        </div>
        {!c.available ? (
          <p className="text-sm text-muted-foreground">No earlier data to compare.</p>
        ) : (
          <>
            {/* Fixed column widths from the small breakpoint up, so opening Spending never moves the figures
                sideways; on a phone the columns fit their figures instead. */}
            <Table aria-label="Spending, income and left over" className="sm:table-fixed phone:text-xs phone:[&_td]:px-1 phone:[&_th]:px-1">
              <TableHeader>
                <TableRow>
                  <TableHead className="sm:w-2/5">
                    <span className="sr-only">A month, on average</span>
                  </TableHead>
                  <TableHead className="whitespace-normal text-right sm:w-1/5">{labelOf(left)}</TableHead>
                  <TableHead className="whitespace-normal text-right sm:w-1/5">{labelOf(right)}</TableHead>
                  <TableHead className="whitespace-normal text-right sm:w-1/5">Difference</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="font-medium">
                    {c.lines.length > 0 ? (
                      <button
                        type="button"
                        aria-expanded={linesOpen}
                        aria-label={linesOpen ? "Spending, hide the spending lines" : "Spending, show the spending lines"}
                        onClick={() => setLinesOpen((open) => !open)}
                        className="inline-flex min-h-6 items-center gap-1 text-left underline-offset-4 hover:underline"
                      >
                        <ChevronRightIcon aria-hidden="true" className={`size-4 ${linesOpen ? "rotate-90" : ""}`} />
                        Spending
                      </button>
                    ) : (
                      "Spending"
                    )}
                  </TableCell>
                  {figures(c.left.averages.spendingCents, c.right.averages.spendingCents, c.difference.spendingCents)}
                </TableRow>
                {linesOpen &&
                  c.lines.map((line) => (
                    <TableRow key={line.line} data-testid="compare-line" className="text-muted-foreground">
                      <TableCell className="whitespace-normal pl-7">{line.line}</TableCell>
                      {figures(line.leftCents, line.rightCents, line.differenceCents)}
                    </TableRow>
                  ))}
                <TableRow>
                  <TableCell className="font-medium">Income</TableCell>
                  {figures(c.left.averages.incomeCents, c.right.averages.incomeCents, c.difference.incomeCents)}
                </TableRow>
                <TableRow>
                  <TableCell className="font-medium">Left over</TableCell>
                  {figures(c.left.averages.leftOverCents, c.right.averages.leftOverCents, c.difference.leftOverCents)}
                </TableRow>
              </TableBody>
            </Table>
            <p className="text-xs text-muted-foreground">
              Difference is the second period less the first. The arrow beside Spending shows each spending line, listed by the size of the difference. A month with no spending counts as zero; months before your records begin are left out.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
