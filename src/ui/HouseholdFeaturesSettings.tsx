import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { potStillTakes } from "../domain/budget-income";
import type { CharityLineStop, CharityStillPlanned } from "../domain/charity-line";
import { potLabel, potTakingNothing } from "../domain/charity-pot";
import { formatCents } from "../domain/money";
import { formatPeriodLabel, localDateIso } from "../domain/period";
import { getCharityLineUI, getSalarySettingsUI, loadDb, stopCharityLineUI } from "./lib/db";
import { getCharityPotUI, setCharityPotUI } from "./lib/db-setup";
import { EXTRA_DESCRIPTIONS, EXTRA_LABELS, type ExtraId } from "../domain/household-features";
import { hidePage, showPage } from "../domain/page-layout";
import { saveHouseholdFeatures, useHouseholdExtras } from "./lib/household-features-store";
import { savePageLayout } from "./lib/page-layout-store";

type LineStill = { line: string; stop: CharityLineStop };

/** What still counts on Charity once its line is stopped, in plain words. */
function stillWords(line: string, still: CharityStillPlanned, from: string): string[] {
  const words: string[] = [];
  if (still.goals) words.push(`Goals still add ${formatCents(still.goals.cents)} a month to ${line}${still.goals.fromMonth > from ? ` starting ${formatPeriodLabel(still.goals.fromMonth)}` : ""}, and your figures count that.`);
  if (still.bigMonths === 1) words.push(`A big month planned on ${line} still counts.`);
  if (still.bigMonths > 1) words.push(`${still.bigMonths} big months planned on ${line} still count.`);
  return words;
}

/**
 * Once the pot is stopped, the Charity budget line may still plan money of its own. Say how much a
 * month and offer to stop it: one request that, in every open budget year, makes the line plan nothing
 * of its own from this month on, or changes nothing. The amount is the server's own (charityLineStop).
 * Only the press changes it.
 */
function CharityLineStill({ line, onChanged }: { line: LineStill; onChanged?: () => void }) {
  const [state, setState] = useState<"ask" | "busy" | "failed">("ask");
  const [done, setDone] = useState<{ stopped: CharityLineStop; still: CharityStillPlanned } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { stop } = line;
  const press = async () => {
    setState("busy"); setError(null);
    try {
      setDone(await stopCharityLineUI(stop.cents));
      onChanged?.();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save. Try again."); setState("failed"); }
  };
  if (done) {
    const still = stillWords(line.line, done.still, done.stopped.fromMonth);
    return <p role="status" className="text-sm text-muted-foreground">Your {line.line} budget line now plans nothing{done.still.goals || done.still.bigMonths > 0 ? " of its own" : ""} from {formatPeriodLabel(done.stopped.fromMonth)} on. {still.length ? `${still.join(" ")} ` : ""}Earlier months keep their budget.</p>;
  }
  const thisMonth = localDateIso().slice(0, 7);
  return <div role="status" className="flex flex-col gap-2 text-sm">
    <p>Your {line.line} budget line still plans {formatCents(stop.cents)} a month{stop.centsFrom > thisMonth ? ` starting ${formatPeriodLabel(stop.centsFrom)}` : ""}, and your figures still count it.</p>
    <div><Button type="button" variant="outline" size="sm" disabled={state === "busy"} onClick={() => void press()}>Also stop planning {formatCents(stop.cents)} a month for {line.line}</Button></div>
    {state === "failed" && <p className="text-destructive">{error ?? "Could not save. Try again."}</p>}
  </div>;
}

/** What a stop of the Charity line would do; null when there is nothing to stop or it cannot be read. */
async function readCharityLine(): Promise<LineStill | null> {
  try {
    const { line, stop } = await getCharityLineUI();
    return stop ? { line, stop } : null;
  } catch {
    return null; // No Charity line, or no answer: no offer, and nothing about the line changed.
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
