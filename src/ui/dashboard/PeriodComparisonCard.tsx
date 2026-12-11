// src/ui/dashboard/PeriodComparisonCard.tsx -- "Compare periods": any two of seven ranges side by
// side as monthly averages (spending, income, left over), then each spending line, with the
// difference. Display only: every figure comes from src/domain/period-comparison.ts, read on
// today whatever month the Dashboard shows, from the budget of record's rows (never a what-if).
//
// App-specific business UI wired to the user's data, so no registry search: it is built from the
// app's installed Card, Select and Table, laid out like IncomeCard.
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import type { MonthSource } from "../../domain/dashboard-month";
import { formatCents } from "../../domain/money";
import { formatMonthShort } from "../../domain/period";
import { buildPeriodComparison, COMPARISON_RANGES, type ComparisonPeriod, type ComparisonRangeId } from "../../domain/period-comparison";

/** Lines shown before "Show every line". */
const FIRST_LINES = 8;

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
  const [allLines, setAllLines] = useState(false);
  const c = useMemo(() => buildPeriodComparison(source, left, right), [source, left, right]);
  const lines = allLines ? c.lines : c.lines.slice(0, FIRST_LINES);
  const rows = [
    { label: "Spending", l: c.left.averages.spendingCents, r: c.right.averages.spendingCents, d: c.difference.spendingCents },
    { label: "Income", l: c.left.averages.incomeCents, r: c.right.averages.incomeCents, d: c.difference.incomeCents },
    { label: "Left over", l: c.left.averages.leftOverCents, r: c.right.averages.leftOverCents, d: c.difference.leftOverCents },
  ];
  const head = (
    <TableRow>
      <TableHead>A month, on average</TableHead>
      <TableHead className="text-right">{labelOf(left)}</TableHead>
      <TableHead className="text-right">{labelOf(right)}</TableHead>
      <TableHead className="text-right">Difference</TableHead>
    </TableRow>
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
            <Table aria-label="Spending, income and left over">
              <TableHeader>{head}</TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.label}>
                    <TableCell className="font-medium">{row.label}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{formatCents(row.l)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{formatCents(row.r)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{signed(row.d)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {c.lines.length > 0 && (
              <Table aria-label="Spending by line">
                <TableHeader>
                  <TableRow>
                    <TableHead>Line, a month on average</TableHead>
                    <TableHead className="text-right">{labelOf(left)}</TableHead>
                    <TableHead className="text-right">{labelOf(right)}</TableHead>
                    <TableHead className="text-right">Difference</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((line) => (
                    <TableRow key={line.line} data-testid="compare-line">
                      <TableCell>{line.line}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{formatCents(line.leftCents)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{formatCents(line.rightCents)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{signed(line.differenceCents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {c.lines.length > FIRST_LINES && (
              <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setAllLines((v) => !v)}>
                {allLines ? "Show fewer lines" : `Show every line (${c.lines.length})`}
              </Button>
            )}
            <p className="text-xs text-muted-foreground">
              Difference is the second period less the first. Lines are listed by the size of the difference. A month with no spending counts as zero; months before your records begin are left out.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
