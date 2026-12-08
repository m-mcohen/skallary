import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { charityLineStillPlans, potStillTakes } from "../domain/budget-income";
import { potLabel, potTakingNothing } from "../domain/charity-pot";
import { formatCents } from "../domain/money";
import { formatPeriodLabel, localDateIso } from "../domain/period";
import { changeBudgetLineUI, getBudgetLinesUI, getSalarySettingsUI, listPlansUI, loadDb } from "./lib/db";
import { MAASER_CATEGORY } from "../domain/scenario";
import { getCharityPotUI, setCharityPotUI } from "./lib/db-setup";
import { EXTRA_DESCRIPTIONS, EXTRA_LABELS, type ExtraId } from "../domain/household-features";
import { hidePage, showPage } from "../domain/page-layout";
import { saveHouseholdFeatures, useHouseholdExtras } from "./lib/household-features-store";
import { savePageLayout } from "./lib/page-layout-store";

type LineStill = NonNullable<ReturnType<typeof charityLineStillPlans>>;

/**
 * Once the pot is stopped, the Charity budget line may still plan money of its own. Say how much a
 * month and offer to set the line to $0 from this month on. Only the press changes it.
 */
function CharityLineStill({ line, onChanged }: { line: LineStill; onChanged?: () => void }) {
  const [state, setState] = useState<"ask" | "busy" | "done" | "failed">("ask");
  const from = line.stops.reduce((m, s) => (s.fromMonth < m ? s.fromMonth : m), line.stops[0].fromMonth);
  const stop = async () => {
    setState("busy");
    try {
      const db = await loadDb();
      for (const s of line.stops) await changeBudgetLineUI(db, s.planId, MAASER_CATEGORY, s.fromMonth, 0);
      setState("done"); onChanged?.();
    } catch { setState("failed"); }
  };
  if (state === "done") return <p role="status" className="text-sm text-muted-foreground">Your {MAASER_CATEGORY} budget line now plans nothing from {formatPeriodLabel(from)} on. Earlier months keep their budget.</p>;
  return <div role="status" className="flex flex-col gap-2 text-sm">
    <p>Your {MAASER_CATEGORY} budget line still plans {formatCents(line.cents)} a month{line.fromMonth > from ? ` starting ${formatPeriodLabel(line.fromMonth)}` : ""}, and your figures still count it.</p>
    <div><Button type="button" variant="outline" size="sm" disabled={state === "busy"} onClick={() => void stop()}>Also stop planning {formatCents(line.cents)} a month for {MAASER_CATEGORY}</Button></div>
    {state === "failed" && <p className="text-destructive">Could not save. Try again.</p>}
  </div>;
}

/** The Charity line across every budget year, as the Forecast reads it; null when it plans nothing or cannot be read. */
async function readCharityLine(): Promise<LineStill | null> {
  try {
    const db = await loadDb();
    const plans = await listPlansUI(db);
    const budgets = await Promise.all(plans.map(async (plan) => ({ plan, lines: await getBudgetLinesUI(db, plan.id) })));
    return charityLineStillPlans(budgets, localDateIso().slice(0, 7));
  } catch {
    return null; // No offer: nothing about the line changed.
  }
}

/**
 * Hiding the Charity pot extra keeps the pot's figures. When the pot still takes money, a share of
 * pay or a set amount, say how much a month (as the Forecast counts it) and offer to stop the pot itself.
 * Once it is stopped, a Charity budget line that still plans money gets its own offer (CharityLineStill).
 */
function CharityStillOn({ cents, name, fromPay, startsLater, onChanged }: { cents: number; name: string; fromPay: boolean; startsLater: string | null; onChanged?: () => void }) {
  const [state, setState] = useState<"ask" | "busy" | "done" | "failed">("ask");
  const [line, setLine] = useState<LineStill | null>(null);
  const stop = async () => {
    setState("busy");
    try {
      const pot = await getCharityPotUI();
      if (pot) await setCharityPotUI(potTakingNothing(pot));
      setState("done"); onChanged?.();
    } catch { setState("failed"); return; }
    setLine(await readCharityLine());
  };
  if (state === "done") return <div className="flex flex-col gap-2">
    <p role="status" className="text-sm text-muted-foreground">{name} now puts nothing aside. Its settings are kept for when you turn it back on.</p>
    {line && <CharityLineStill line={line} onChanged={onChanged} />}
  </div>;
  return <div role="status" className="flex flex-col gap-2 rounded-md border p-3 text-sm">
    <p>The Charity pot is hidden, but {name} still puts {formatCents(cents)} a month aside{fromPay ? " from your pay" : ""}{startsLater ? ` starting ${formatPeriodLabel(startsLater)}` : ""}, and your figures still count it.</p>
    <div><Button type="button" variant="outline" size="sm" disabled={state === "busy"} onClick={() => void stop()}>Also stop putting money aside</Button></div>
    {state === "failed" && <p className="text-destructive">Could not save. Try again.</p>}
  </div>;
}

// Registry reviewed: @shadcn/switch. Reuse the installed Switch, Card and Button.
export function FeatureChoices({ onStateChange, onChanged }: { onStateChange?: (blocked: boolean) => void; onChanged?: () => void }) {
  const extras = useHouseholdExtras();
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // The pot's name when the Charity pot extra is switched back on while the pot itself is stopped.
  const [potStopped, setPotStopped] = useState<string | null>(null);
  const [potStillOn, setPotStillOn] = useState<{ cents: number; name: string; fromPay: boolean; startsLater: string | null } | null>(null);
  useEffect(() => { onStateChange?.(pending > 0 || error !== null); }, [pending, error, onStateChange]);
  const change = async (id: ExtraId, on: boolean) => {
    setPending((n) => n + 1); setError(null);
    try {
      if (id === "goals" || id === "whatif") await savePageLayout((current) => on ? showPage(current, id) : hidePage(current, id));
      else await saveHouseholdFeatures((current) => ({ ...current, [id]: on }));
      if (id === "charityPot") void checkPot(on);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save. Try again."); }
    finally { setPending((n) => n - 1); }
  };
  const checkPot = async (on: boolean) => {
    setPotStillOn(null); setPotStopped(null);
    if (on) {
      try {
        const pot = await getCharityPotUI();
        if (pot && !pot.on) setPotStopped(potLabel(pot));
      } catch {
        // No message: nothing about the pot changed.
      }
      return;
    }
    try {
      const salary = await getSalarySettingsUI(await loadDb());
      const thisMonth = localDateIso().slice(0, 7);
      const takes = potStillTakes(salary, thisMonth);
      if (takes) setPotStillOn({ cents: takes.cents, name: potLabel(salary.pot), fromPay: salary.pot?.kind === "percent", startsLater: takes.fromMonth > thisMonth ? takes.fromMonth : null });
    } catch {
      // No message: the pot's figures are unchanged either way.
    }
  };
  return <div className="flex flex-col gap-3">
    {(Object.keys(EXTRA_LABELS) as ExtraId[]).map((id) => <div key={id} className="flex items-center justify-between gap-3 text-sm">
      <div className="flex flex-col gap-0.5"><span>{EXTRA_LABELS[id]}</span><span id={`extra-${id}-about`} className="text-muted-foreground">{EXTRA_DESCRIPTIONS[id]}</span></div>
      <Switch aria-label={EXTRA_LABELS[id]} aria-describedby={`extra-${id}-about`} checked={extras[id]} disabled={pending > 0} onCheckedChange={(on) => void change(id, on)} />
    </div>)}
    {potStillOn && !extras.charityPot && <CharityStillOn {...potStillOn} onChanged={onChanged} />}
    {potStopped && extras.charityPot && <p role="status" className="text-sm">{potStopped} is stopped, so nothing is put aside. To start it again, go to <a href="#/settings/salary" className="underline underline-offset-4">Settings, Salary</a>.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
export default function HouseholdFeaturesSettings({ onChanged }: { onChanged?: () => void }) {
  return <Card><CardHeader><CardTitle>Features</CardTitle></CardHeader><CardContent className="flex flex-col gap-4">
    <p className="text-sm text-muted-foreground">Choose the extras you want to see. Switching one off keeps its saved data and every figure. You can restore it here.</p>
    <FeatureChoices onChanged={onChanged} />
  </CardContent></Card>;
}
