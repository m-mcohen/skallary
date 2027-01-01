// src/ui/BillsSection.tsx
//
// The Recurring screen.
//
// Top: the month summary, Monarch's "remaining due" with what was paid beside it.
// Then every recurring charge, each with Not recurring, and the ones the user hid, each
// with Show again (the undo). The two budget checks earn the bottom of the
// screen: a recurring charge with no budget line is a bill the budget does
// not plan for, and a fixed cost with no recurring charge is either a dead
// subscription or a feed that stopped reporting it.
import { useEffect, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import { coveredBySeries, expectedForMonth, ordinalDay, withExpected, type ExpectedCharge } from "../domain/expected-charges";
import { formatCents } from "../domain/money";
import { formatPeriodLabel, lastMonthsRange, localDateIso } from "../domain/period";
import type { RecurringSeries } from "../domain/recurring";
import { CADENCE_LABELS } from "../domain/recurring-choices";
import { seriesForTab, type RecurringTab } from "../domain/recurring-tabs";
import { missedDate, recurringMonth, shortDate } from "../domain/recurring-month";
import MonthSelect, { CHOICES_UNAVAILABLE, EXPECTED_UNAVAILABLE, monthFor, type WhichMonth } from "./recurring/MonthSelect";
import RecurringMonthList, { SeriesLink } from "./recurring/RecurringMonthList";
import { useRecurring, type RecurringDataLayer } from "./recurring/useRecurring";
import ExpectedChargeDialog from "./recurring/ExpectedChargeDialog";
import { useConfirm } from "./ConfirmDialog";
import { getBudgetLinesUI, loadDb } from "./lib/db";
import { ledgerHref } from "./lib/ledger-link";
import { spendingLines } from "./yearly/words";

const MONEY = "font-mono tabular-nums";
const BACKS = { monthly: "#/recurring", yearly: "#/recurring/yearly" } as const;

export interface BillsSectionProps {
  /** Which charges this page lists: Monthly (weekly, every two weeks, monthly) or Yearly (quarterly, yearly). Defaults to Monthly. */
  tab?: RecurringTab;
  dataLayer?: Partial<RecurringDataLayer>;
  /** Defaults to today; a prop lets tests pin it. */
  asOfDate?: string;
  /** A new value re-reads everything: a charge was added with "Add a recurring charge". */
  refreshKey?: unknown;
  /** The budget whose spending lines an expected charge's edit offers. */
  planId?: string | null;
}

function Figure({ id, label, cents }: { id: string; label: string; cents: number }) {
  return (
    <div className="flex items-baseline justify-between gap-2 sm:block">
      <div className="text-[11px] phone:text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div data-testid={id} className={`text-2xl ${MONEY}`}>
        {formatCents(cents)}
      </div>
    </div>
  );
}

export default function BillsSection({ dataLayer, asOfDate, tab = "monthly", refreshKey = 0, planId = null }: BillsSectionProps) {
  const asOf = asOfDate ?? localDateIso();
  const { phase, data, save, remove, refresh, deps } = useRecurring(dataLayer, asOf, refreshKey);
  const [which, setWhich] = useState<WhichMonth>("this");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ExpectedCharge | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const confirm = useConfirm();
  // The budget's spending lines, for an expected charge's edit.
  useEffect(() => {
    if (!editing || !planId) return;
    let cancelled = false;
    void loadDb()
      .then((db) => getBudgetLinesUI(db, planId))
      .then((rows) => !cancelled && setLines(spendingLines(rows.map((l) => l.planningCategory))))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [editing, planId]);

  if (phase === "loading") return <Skeleton className="h-96 w-full" />;
  if (phase === "unavailable") {
    return (
      <Alert>
        <AlertTitle>Not connected</AlertTitle>
        <AlertDescription>The local server is not reachable. Restart the app.</AlertDescription>
      </Alert>
    );
  }
  if (!data) return null;

  const yearly = tab === "yearly";
  const month = recurringMonth(seriesForTab(data.series, tab), monthFor(which, asOf), asOf);
  // Charges the household expects are monthly: they show and count on Monthly only.
  const expectedItems = yearly
    ? []
    : expectedForMonth(data.expected, { month: monthFor(which, asOf), today: asOf, txns: data.prepared, mapping: data.mapping, renames: data.renames, series: data.series });
  const totals = withExpected(month, expectedItems);
  const accountName = (id: string) => data.accountNames[id] ?? "Unknown account";
  const hidden = data.choices.filter((c) => c.choice === "not_recurring");
  const detectedSeries = seriesForTab(data.audit.detectedSeries, tab);
  const unbudgetedSeries = seriesForTab(data.audit.unbudgetedSeries, tab);
  const { missingActuals } = data.audit;
  // "Found by" says something only once the user has marked a charge.
  const anyMarked = detectedSeries.some((s) => s.source === "marked");

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const hide = (s: RecurringSeries) =>
    act(() => save({ payeeKey: s.key, accountId: s.accountId, choice: "not_recurring", cadence: null, label: s.label, ...(s.markAmountCents == null ? {} : { amountCents: s.markAmountCents }) }));

  // "Aug 6", or "Sep 29, 2025" when it is not this year: ISO dates wrapped mid-number at 1280 px.
  const day = (date: string) => (date.slice(0, 4) === asOf.slice(0, 4) ? shortDate(date) : `${shortDate(date)}, ${date.slice(0, 4)}`);
  const next = (s: RecurringSeries) => {
    const missed = missedDate(s, asOf);
    return missed ? `Missed ${day(missed)}` : day(s.nextExpected);
  };

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>Not saved</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {data.choicesUnavailable && (
        <p className="text-sm text-muted-foreground">{CHOICES_UNAVAILABLE}</p>
      )}
      {data.expectedUnavailable && !yearly && (
        <p className="text-sm text-muted-foreground">{EXPECTED_UNAVAILABLE}</p>
      )}

      <Card data-testid="recurring-month">
        <CardHeader>
          <CardTitle className="text-base">{which === "this" ? "This month" : "Next month"}</CardTitle>
          <CardAction>
            <MonthSelect value={which} onChange={setWhich} />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {/* One under another on a narrow screen: three amounts side by side ran into each other. */}
          <div className="grid gap-2 sm:grid-cols-3 sm:gap-4">
            <Figure id="recurring-expected" label="Expected" cents={totals.expectedCents} />
            <Figure id="recurring-paid" label="Paid" cents={totals.paidCents} />
            <Figure id="recurring-due" label="Remaining due" cents={totals.remainingCents} />
          </div>
          {month.items.length === 0 && expectedItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing recurring is due {which === "this" ? "this" : "next"} month.</p>
          ) : (
            <RecurringMonthList month={month} accountNames={data.accountNames} asOf={asOf} back={BACKS[tab]} expected={expectedItems} />
          )}
        </CardContent>
      </Card>

      {!yearly && data.expected.length > 0 && (
        <Card data-testid="expected-charges">
          <CardHeader>
            <CardTitle className="text-base">Charges you expect</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-2 text-xs text-muted-foreground">
              Added under Not in my spending yet. Each counts in what is still due until a charge from it comes in.
            </p>
            <ul className="divide-y">
              {data.expected.map((c) => {
                const joined = coveredBySeries(c, data.series, data.renames);
                return (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium">{c.label}</span>
                        {joined && <Badge variant="secondary" className="shrink-0">Now a recurring charge</Badge>}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatCents(c.amountCents)} due about the {ordinalDay(c.dayOfMonth)}, from {formatPeriodLabel(c.startMonth)} &middot;{" "}
                        {c.accountId ? accountName(c.accountId) : "Any account"} &middot; {c.planningCategory}
                      </span>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button variant="outline" size="sm" disabled={busy} aria-label={`Edit ${c.label}`} onClick={() => setEditing(c)}>
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        aria-label={`Remove ${c.label}`}
                        onClick={() =>
                          confirm.ask({
                            title: `Remove ${c.label}?`,
                            description: "It stops showing under Recurring and no longer counts in what is still due. Payments already made are not changed.",
                            confirmLabel: "Remove charge",
                            onConfirm: () =>
                              void act(async () => {
                                await deps.removeExpectedCharge(c.id);
                                await refresh();
                              }),
                          })
                        }
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
      {editing && (
        <ExpectedChargeDialog
          charge={editing}
          lines={lines}
          accounts={Object.entries(data.accountNames).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))}
          today={asOf}
          update={deps.updateExpectedCharge}
          onClose={() => setEditing(null)}
          onSaved={() => void refresh()}
        />
      )}
      {confirm.dialog}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {detectedSeries.length} {detectedSeries.length === 1 ? "charge" : "charges"} on a rhythm
          </CardTitle>
        </CardHeader>
        <CardContent>
          {detectedSeries.length === 0 ? (
            <p className="text-sm text-muted-foreground">{yearly ? "No quarterly or yearly charges found yet." : "No recurring charges found yet."}</p>
          ) : (
            // A narrow window scrolls the table inside its card, never the whole page.
            <div className="relative overflow-x-auto scroll-hint">
            <table data-testid="detected-series" className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="pb-2 pr-3">Merchant</th>
                  <th className="pb-2 text-right">Usual</th>
                  <th className="whitespace-nowrap pb-2 pl-3 text-right">Last charge</th>
                  <th className="pb-2 pl-3 pr-3 text-right">Next</th>
                  <th className="pb-2 pr-3 text-right">Charges</th>
                  <th className="pb-2 pl-3 pr-3">Category</th>
                  {anyMarked && <th className="whitespace-nowrap pb-2 pr-3">Found by</th>}
                  <th className="pb-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {detectedSeries.map((s) => (
                  <tr key={`${s.accountId}|${s.key}`} className="border-b last:border-0">
                    {/* How often and the account sit under the name, as in the month list: ten
                        columns did not fit beside the sidebar at 1280 px. */}
                    <td className="py-1.5 pr-3">
                      <div className="flex min-w-0 flex-col phone:min-w-36">
                        <SeriesLink s={s} back={BACKS[tab]} />
                        <span className="text-xs text-muted-foreground">
                          {CADENCE_LABELS[s.cadence]} &middot; {accountName(s.accountId)}
                        </span>
                      </div>
                    </td>
                    <td className={`whitespace-nowrap py-1.5 text-right ${MONEY}`}>{formatCents(Math.abs(s.typicalAmountCents))}</td>
                    <td className="whitespace-nowrap py-1.5 pl-3 text-right">{day(s.lastSeen)}</td>
                    <td className="whitespace-nowrap py-1.5 pl-3 pr-3 text-right">{next(s)}</td>
                    <td className={`py-1.5 pr-3 text-right ${MONEY}`}>{s.occurrenceCount}</td>
                    <td className="max-w-48 truncate py-1.5 pl-3 pr-3 text-muted-foreground" title={s.planningCategory ?? "Uncategorized"}>
                      {s.planningCategory ?? "Uncategorized"}
                    </td>
                    {anyMarked && <td className="whitespace-nowrap py-1.5 pr-3 text-muted-foreground">{s.source === "marked" ? "you" : "the app"}</td>}
                    <td className="py-1.5 text-right">
                      {/* A button that says what it does; "Not recurring" read as a status. */}
                      <Button variant="outline" size="sm" disabled={busy} aria-label={`Mark as not recurring: ${s.label}`} onClick={() => void hide(s)}>
                        Mark as not recurring
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </CardContent>
      </Card>

      {!yearly && hidden.length > 0 && (
        <Card data-testid="recurring-hidden">
          <CardHeader>
            <CardTitle className="text-base">Charges you said are not recurring</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {hidden.map((c) => (
                <li key={`${c.accountId}|${c.payeeKey}|${c.amountCents ?? 0}`} className="flex items-center gap-3 py-1.5 text-sm">
                  <span className="flex-1 truncate">
                    {c.label}
                    <span className="ml-2 text-xs text-muted-foreground">{accountName(c.accountId)}</span>
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    aria-label={`Show again: ${c.label}`}
                    onClick={() => void act(() => remove(c.payeeKey, c.accountId, c.amountCents ?? null))}
                  >
                    Show again
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card data-testid="audit-unbudgeted">
          <CardHeader>
            <CardTitle className="text-base">Recurring charges your budget has no line for</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-2 text-xs text-muted-foreground">
              A charge is planned for when its category has an amount on your budget, as a fixed cost or a variable one.
            </p>
            {unbudgetedSeries.length === 0 ? (
              <p className="text-sm text-muted-foreground">Every recurring charge has a line on your budget.</p>
            ) : (
              <ul className="divide-y">
                {unbudgetedSeries.map((s) => (
                  <li key={`${s.accountId}|${s.key}`} className="flex items-center gap-3 py-1.5 text-sm">
                    <span className="flex-1 truncate">{s.label}</span>
                    <span className={MONEY}>{formatCents(Math.abs(s.typicalAmountCents))}</span>
                    <span className="text-xs text-muted-foreground">{s.planningCategory ?? "Uncategorized"}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {!yearly && <Card data-testid="audit-missing">
          <CardHeader>
            <CardTitle className="text-base">Fixed costs on your budget with no recurring charge found</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-2 text-xs text-muted-foreground">
              Fixed cost lines with no matching charge. Rent paid to different names, or groceries, can show here. Click a
              line to see its spending over the last 12 months.
            </p>
            {missingActuals.length === 0 ? (
              <p className="text-sm text-muted-foreground">Every fixed-cost line has a recurring charge behind it.</p>
            ) : (
              <ul className="divide-y">
                {missingActuals.map((c) => {
                  const { from, to } = lastMonthsRange(12, asOf);
                  const href = ledgerHref({ label: `${c}, last 12 months`, back: "#/recurring", categories: [c], kind: "expense", from, to });
                  return (
                    <li key={c} className="py-1.5 text-sm">
                      <a href={href} className="underline-offset-4 hover:underline">
                        {c}
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>}
      </div>
    </div>
  );
}
