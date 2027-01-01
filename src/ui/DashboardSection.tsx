// src/ui/DashboardSection.tsx
//
// The landing screen, and the masthead's inheritor.
//
// Retiring the masthead was never about its numbers -- they were good. It was
// about a 480px full-bleed hero sitting above every screen in the app,
// including the eight that did not want it. Here the same figures sit on the
// one screen whose whole job is to show them.
//
// The Dashboard answers "how is this
// month going, and how close am I to my goals?". The runway headline, its curve
// and the Runs out tile left (Runway has its own screen), and the balance sheet
// moved to Accounts, Balances. In their place: This month so far, a Goals card,
// Waiting on you, the small tiles, and the provenance line.
//
// A month bar at the top switches
// months. A past month shows how it ended: the spending, income and recurring
// cards read that whole month, and the spending card adds budget against
// actual. Goals, Waiting on you and the tiles are balances, plans or today's
// list, so they keep today's figure and say "As of today". The month lives in
// the link (#/dashboard?month=2026-08). This month reads exactly as before.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import NowSection from "./NowSection";
import ThisMonthCard from "./dashboard/ThisMonthCard";
import SpendingChartCard from "./dashboard/SpendingChartCard";
import PeriodComparisonCard from "./dashboard/PeriodComparisonCard";
import RecurringPanel from "./dashboard/RecurringPanel";
import IncomeCard from "./dashboard/IncomeCard";
import GoalsCard from "./dashboard/GoalsCard";
import YearlyHeadsUp from "./dashboard/YearlyHeadsUp";
import { formatMonthShort, formatPeriodLabel, localDateIso, monthBounds } from "../domain/period";
import { bankProblemShort } from "../domain/bank-problems";
import { monthEnded, monthFromLink, monthNav } from "../domain/dashboard-month";
import MonthBar from "./dashboard/MonthBar";
import { dashboardHref, useMonthInLink } from "./dashboard/month-link";
import { ledgerHref } from "./lib/ledger-link";
import { formatCents } from "../domain/money";
import InfoPoint from "./help/InfoPoint";
import type { HeadState } from "./lib/useMastheadSummary";
import type { ReactNode } from "react";
import { addDashboardEdit, applyDashboardEdits, resolveDashboard, type DashboardEdit } from "../domain/dashboard-layout";
import DashboardCustomize from "./dashboard/DashboardCustomize";
import FirstStepsCard from "./dashboard/FirstStepsCard";
import { Button } from "@/components/ui/button";
import { saveDashboardLayout, useDashboardLayout } from "./lib/dashboard-layout-store";
import { usePageLayout } from "./lib/page-layout-store";
import { useHouseholdFeatures } from "./lib/household-features-store";
import { useFirstSteps } from "./lib/first-steps-store";

export interface DashboardSectionProps {
  /** null until the first read lands. */
  summary: HeadState | null;
  planId: string | null;
  onChanged: () => void;
  /** A what-if is on: Monthly budget follows it, Fixed and Variable do not. */
  whatIfOn?: boolean;
  /** The local server cannot be reached: the shell's Not connected banner explains, so no loading blocks or advice here. */
  unavailable?: boolean;
}

// One way to write money: $ always, a minus sign
// for money out, red only for a real shortfall. A budget is a plain amount a
// month, so the red parentheses these tiles carried until then are gone.
const money = (c: number) => formatCents(c);

/**
 * "Trailing 12mo" is the one figure here that is a sum of transactions: the
 * total of twelve complete months, divided by 12. Its ledger spans those months
 * and carries the divisor, so the ledger shows the average and the total it came
 * from. Every other figure on this screen is a balance, a plan line, or a
 * projection, and a list of transactions would not add up to it.
 */
function trailingHref(summary: HeadState, back: string): string | undefined {
  const window = summary.trailingWindow ?? [];
  if (window.length < 2 || summary.trailingCents === 0) return undefined;
  return ledgerHref({
    label: `Spending, trailing ${window.length} months`,
    back,
    kind: "expense",
    from: monthBounds(window[0]).from,
    to: monthBounds(window[window.length - 1]).to,
    divideBy: window.length,
  });
}

/** Under the tile: exactly which months it averages, so it is never read as the Compare periods card's Last 12 months (this month so far plus 11). */
function trailingMonthsNote(window: string[]): string | null {
  if (window.length === 0) return null;
  const first = formatMonthShort(window[0]);
  const last = formatMonthShort(window[window.length - 1]);
  const span = window.length === 1 ? first : `${first} to ${last}`;
  return `${window.length === 1 ? "1 full month" : `${window.length} full months`}: ${span}`;
}

function since(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "never";
  return d.toLocaleDateString("en-US", { day: "numeric", month: "short" });
}

/** "Synced Dec 8", or "Not synced yet" before the first sync. */
function syncedWords(iso: string | null): string {
  const day = since(iso);
  return day === "never" ? "Not synced yet" : `Synced ${day}`;
}

const FIGURE = "font-mono tabular-nums text-2xl";

/** Under a tile while a past month is shown: the tile is today's figure, whatever the month. */
function asOfToday(id: string) {
  return (
    <p data-testid={`dash-asof-${id}`} className="pt-1 text-xs text-muted-foreground">
      As of today
    </p>
  );
}

/**
 * A stat tile. Not a chart: one number, its label, and nothing else competing
 * for the reading.
 */
function Figure({
  id,
  label,
  value,
  termId,
  href,
  note,
}: {
  id: string;
  label: string;
  value: string;
  /** Set when the figure is a sum of transactions: it then opens the ledger behind it. */
  href?: string;
  /** One line under the figure, for a comparison. */
  note?: ReactNode;
  /** Glossary id: puts an info point beside the label (src/help/glossary.ts). */
  termId?: string;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-1.5 text-[11px] phone:text-xs uppercase tracking-wider text-muted-foreground">
          {label}
          {termId && <InfoPoint termId={termId} />}
        </div>
        <div data-testid={`dash-figure-${id}`} className={FIGURE}>
          {href ? (
            <a data-ledger="1" href={href} className="underline-offset-4 hover:underline">
              {value}
            </a>
          ) : (
            value
          )}
        </div>
        {note}
      </CardContent>
    </Card>
  );
}

/**
 * What each section's wrapper carries. `data-dash-section` stays as it always was (the yearly heads-up
 * never had one), and `data-dash-slot` names every section, the yearly one included. The classes are
 * the grids the sections always used, so a section with fewer shown cards leaves empty columns.
 */
const SECTION_FRAMES: Record<string, { section: string | undefined; className?: string }> = {
  chart: { section: "chart" },
  "spending-income": { section: "spending-income", className: "grid items-start gap-section lg:grid-cols-2" },
  "period-comparison": { section: "period-comparison" },
  waiting: { section: "waiting", className: "flex flex-col gap-2" },
  yearly: { section: undefined, className: "empty:hidden" },
  tiles: { section: "tiles", className: "grid gap-section md:grid-cols-2 lg:grid-cols-4" },
  recurring: { section: "recurring" },
  goals: { section: "goals" },
  budget: { section: "budget", className: "grid gap-section md:grid-cols-2" },
};

/**
 * Whether any section drew something. A card can be on and still draw nothing (the yearly heads-up
 * with nothing to look at), so this reads what is on the page, not the layout. The wrapper that only
 * names a card (data-dash-card) is not content.
 */
function slotsHaveContent(root: HTMLElement): boolean {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-dash-slot]")).some(
    (slot) =>
      (slot.textContent ?? "").trim() !== "" ||
      Array.from(slot.querySelectorAll("*")).some((el) => !el.hasAttribute("data-dash-card")),
  );
}

function LoadingDashboard() {
  // Skeletons, never zeros: "$0.00" is a claim about the money, and there
  // isn't one yet.
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-64 w-full" />
      <div className="grid gap-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
      <Skeleton className="h-72 w-full" />
    </div>
  );
}

export default function DashboardSection(props: DashboardSectionProps) {
  if (!props.summary && props.unavailable) return null;
  if (!props.summary) return <LoadingDashboard />;
  return <Dashboard {...props} summary={props.summary} />;
}

function Dashboard({ summary, planId, onChanged, whatIfOn = false }: DashboardSectionProps & { summary: HeadState }) {
  const { reading } = summary;
  const savedLayout = useDashboardLayout();
  const pageLayout = usePageLayout();
  const features = useHouseholdFeatures();
  const hiddenPages = features.yearlyBills ? pageLayout.hidden : [...pageLayout.hidden, "yearly"];
  const firstStepsShown = useFirstSteps().show;
  // Whether the cards below drew anything, read from the page itself (see slotsHaveContent).
  const slotsRef = useRef<HTMLDivElement>(null);
  const [anyDrawn, setAnyDrawn] = useState(true);
  useLayoutEffect(() => {
    const root = slotsRef.current;
    if (!root) return;
    const check = () => setAnyDrawn(slotsHaveContent(root));
    check();
    const watch = new MutationObserver(check);
    watch.observe(root, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, []);
  // Customize: what the person did, as a list of edits (null while the panel is closed). The cards
  // below show the saved layout with these edits laid on it, so the Dashboard is the preview. Done lays
  // the same edits on the layout saved at that moment, so another window's changes are kept.
  const [edits, setEdits] = useState<DashboardEdit[] | null>(null);
  const customizeRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // Closing the panel removes the control that had focus, so focus goes back to the Customize button.
  useEffect(() => {
    if (wasOpen.current && !edits) customizeRef.current?.focus();
    wasOpen.current = edits !== null;
  }, [edits]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const previewed = edits ? applyDashboardEdits(savedLayout, edits) : savedLayout;
  const draft = edits ? (typeof previewed === "string" ? savedLayout : previewed) : null;
  const layout = draft ?? savedLayout;
  const closeCustomize = () => {
    setEdits(null);
    setSaveError(null);
  };
  const addEdit = (edit: DashboardEdit) => setEdits((list) => (list ? addDashboardEdit(savedLayout, list, edit) : list));
  const finishCustomize = () => {
    if (!edits) return;
    // Nothing changed here: nothing is written, so nothing another window saved is touched.
    if (edits.length === 0) return closeCustomize();
    setSaving(true);
    setSaveError(null);
    const made = edits;
    saveDashboardLayout((current) => applyDashboardEdits(current, made)).then(
      () => {
        setSaving(false);
        setEdits(null);
      },
      () => {
        setSaving(false);
        setSaveError("Could not save. Try again.");
      },
    );
  };
  const customizeButton = edits ? null : (
    <Button
      type="button"
      variant="outline"
      ref={customizeRef}
      onClick={() => setEdits([])}
    >
      Customize
    </Button>
  );
  const source = summary.monthSource ?? null;
  const today = source?.today ?? localDateIso();
  const [linked, choose] = useMonthInLink(today);
  // Without the rows (not read yet, or the read failed) only this month exists, and there is no bar.
  const month = monthFromLink(source ? linked : null, today, source?.firstMonth ?? null);
  const nav = monthNav(month, today, source?.firstMonth ?? null);
  // A past month, worked once per month chosen. The current month reads what it always read.
  const ended = useMemo(() => (source && !nav.current ? monthEnded(source, month) : null), [source, nav.current, month]);
  const back = dashboardHref(month, today);
  const past = ended != null;
  const note = (id: string) => (past ? asOfToday(id) : undefined);
  // The three budget totals (top bar, these tiles, the Budget screen) price different things; each says which.
  const usualNote = (id: string, text: string) => (
    <>
      <p data-testid={`dash-usual-${id}`} className="pt-1 text-xs text-muted-foreground">
        {text}
      </p>
      {note(id)}
    </>
  );

  // Month bar; then the sections in the household's saved order (standard: the chart alone; spending
  // and income side by side, stacked on a phone; Compare periods; Waiting on you with its link; the yearly heads-up;
  // the tiles; Recurring; Goals; the Fixed and Variable budget cards). A past month keeps the order.
  // The month bar is always first and the footer line always last; neither can be hidden or moved.
  const curves = ended ? ended.curves : summary.spendingCurves ?? null;

  // Every card, by its id (src/domain/dashboard-layout.ts). null: nothing to draw for it right now.
  const cardElements: Record<string, ReactNode> = {
    chart: curves ? (
      <SpendingChartCard
        curves={curves}
        endedLabel={ended ? formatPeriodLabel(month) : null}
        source={source}
        asOf={ended ? monthBounds(month).to : today}
      />
    ) : null,
    "this-month": ended ? (
      <ThisMonthCard spent={ended.spent} curves={ended.curves} ended={{ month, budget: ended.budget, back }} />
    ) : (
      <ThisMonthCard spent={summary.spentThisMonth ?? null} curves={summary.spendingCurves ?? null} />
    ),
    income: ended ? (
      <IncomeCard income={ended.income} ended={{ month, back }} />
    ) : (
      <IncomeCard income={summary.incomeThisMonth ?? null} paySchedule={summary.paySchedule ?? null} />
    ),
    // Two stretches of history side by side, always read on today, whatever month is shown.
    "period-comparison": source ? <PeriodComparisonCard source={source} /> : null,
    // The review queue, and the link into the full Transactions screen filtered to the same rows,
    // directly under it (4B).
    waiting: (
      <>
        <NowSection planId={planId} onChanged={onChanged} asOfToday={past} />
        <a href="#/transactions/needs-category" className="self-start px-1 text-xs text-primary hover:underline">
          Review all uncategorized transactions &rarr;
        </a>
      </>
    ),
    // Only for the current month, whatever the layout says.
    yearly: past ? null : <YearlyHeadsUp />,
    // The small tiles. Today's figures whatever the month.
    drawable: <Figure id="drawable" label="Drawable" value={money(reading.drawableCents)} termId="drawable" note={note("drawable")} />,
    burn: <Figure id="burn" label="Monthly budget" value={money(reading.burnCents)} termId="burn" note={usualNote("burn", "A usual month, charity included. The top bar shows this month's.")} />,
    "held-back": <Figure id="held-back" label="Held back" value={money(summary.heldBackCents)} termId="held-back" note={note("held-back")} />,
    trailing: (
      <Figure
        id="trailing"
        label="Average spent, last 12 months"
        value={money(summary.trailingCents)}
        termId="trailing-spending"
        href={trailingHref(summary, back)}
        note={
          <>
            {summary.trailingWindow && trailingMonthsNote(summary.trailingWindow) && (
              <p data-testid="dash-trailing-months" className="pt-1 text-xs text-muted-foreground">
                {trailingMonthsNote(summary.trailingWindow)}
              </p>
            )}
            {note("trailing")}
          </>
        }
      />
    ),
    recurring: ended ? <RecurringPanel asOfDate={today} pastMonth={month} back={back} /> : <RecurringPanel />,
    goals: <GoalsCard asOfToday={past} />,
    "fixed-costs": (
      <Figure
        id="recurring"
        label={whatIfOn ? "Fixed costs (budget, before the what-if)" : "Fixed costs (budget)"}
        termId="recurring-mark"
        value={money(summary.recurringCents)}
        note={usualNote("recurring", "A usual month")}
      />
    ),
    "variable-costs": (
      <Figure
        id="variable"
        label={whatIfOn ? "Variable costs (budget, before the what-if)" : "Variable costs (budget)"}
        value={money(summary.variableCents)}
        note={usualNote("variable", "A usual month, without one-month changes or big months")}
      />
    ),
  };

  const sections = resolveDashboard(layout, hiddenPages);
  // What actually draws: a card that is on in the layout but has nothing to show in this view (the
  // yearly heads-up in a past month) does not count.
  const drawn = sections
    .map((sec) => ({ sec, cards: sec.cards.filter((c) => !c.hidden && cardElements[c.id] != null) }))
    .filter(({ sec, cards }) => sec.shown && cards.length > 0);
  return (
    <div className="flex flex-col gap-section">
      <div className="flex flex-wrap items-start justify-between gap-2">
        {source && (
          <div data-dash-section="month" className="flex flex-col gap-1">
            <MonthBar nav={nav} onChoose={choose} />
          </div>
        )}
        {/* With no month bar, the button sits alone on its own row. */}
        <div className={source ? "" : "ml-auto"}>{customizeButton}</div>
      </div>
      {/* The first steps card is not a layout card: it sits here whatever the layout says, and has its own Hide this. */}
      <FirstStepsCard onHidden={() => customizeRef.current?.focus()} />
      {draft && (
        <DashboardCustomize
          layout={draft}
          hiddenPages={hiddenPages}
          onEdit={addEdit}
          onDone={finishCustomize}
          onCancel={closeCustomize}
          onReset={() => addEdit({ kind: "reset" })}
          busy={saving}
          error={saveError}
        />
      )}
      {(drawn.length === 0 || !anyDrawn) && (
        <p data-testid="dash-all-hidden" className="px-1 text-sm text-muted-foreground">
          {sections.some((sec) => sec.shown)
            ? "No card has anything to show for this month. Press Customize to bring cards back."
            : firstStepsShown
              ? "Every other card is hidden. Press Customize to bring them back."
              : "Every card is hidden. Press Customize to bring them back."}
        </p>
      )}
      {/* "contents": this wrapper only lets the page be read for drawn cards; the sections stay in the column. */}
      <div ref={slotsRef} className="contents">
        {drawn.map(({ sec, cards }) => {
          const frame = SECTION_FRAMES[sec.id];
          return (
            <div key={sec.id} data-dash-slot={sec.id} data-dash-section={frame.section} className={frame.className}>
              {cards.map((c) =>
                sec.cards.length > 1 ? (
                  // "contents": the wrapper only carries the card's name; the card stays the grid item.
                  <div key={c.id} data-dash-card={c.id} className="contents">
                    {cardElements[c.id]}
                  </div>
                ) : (
                  <Fragment key={c.id}>{cardElements[c.id]}</Fragment>
                ),
              )}
            </div>
          );
        })}
      </div>

      {/* What "Setup" mode's readouts carried: where the numbers came from. */}
      <div className="flex flex-wrap gap-x-6 gap-y-1 px-1 text-xs text-muted-foreground">
        <span>{syncedWords(summary.lastSyncedAt)}</span>
        {/* A bank that needs a sign-in no longer fails the sync, so this is
            where it is said. It reads
            the shared bank-problems list, so a quiet bank is named here too. */}
        {summary.bankProblems && summary.bankProblems.length > 0 && (
          <span data-testid="dash-sign-in" className="text-destructive">
            {summary.bankProblems.map((p) => bankProblemShort(p, today)).join(". ")}
          </span>
        )}
        <span>{summary.ruleCount} rules</span>
        <span
          data-testid="dash-seed"
          className={summary.reseedDue ? "text-destructive" : undefined}
        >
          {summary.reseedDue ? "Review due" : "Reviewed"} {since(summary.lastSeedAt)}
        </span>
        <span>{summary.accountCount} accounts</span>
      </div>
    </div>
  );
}
