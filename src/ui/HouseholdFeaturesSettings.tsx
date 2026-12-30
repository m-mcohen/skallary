import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { potStillTakes } from "../domain/budget-income";
import { NO_CHARITY_LINE, type CharityLineStop, type CharityStillPlanned } from "../domain/charity-line";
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
      setDone(await stopCharityLineUI(stop));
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

/** What a stop of the Charity line would do; null when there is nothing to stop. Throws when it cannot be read. */
async function readCharityLine(): Promise<LineStill | null> {
  try {
    const { line, stop } = await getCharityLineUI();
    return stop ? { line, stop } : null;
  } catch (e) {
    if (e instanceof Error && e.message === NO_CHARITY_LINE) return null; // No Charity line: nothing to stop.
    throw e;
  }
}

type PotStill = { cents: number; name: string; fromPay: boolean };

/**
 * Hiding the Charity pot extra keeps the pot's figures. When the pot still takes money, a share of
 * pay or a set amount, say how much a month (as the Forecast counts it) and offer to stop the pot itself.
 */
function CharityStillOn({ cents, name, fromPay, startsLater, onStopped }: PotStill & { startsLater: string | null; onStopped: () => void }) {
  const [state, setState] = useState<"ask" | "busy" | "failed">("ask");
  const stop = async () => {
    setState("busy");
    try {
      const pot = await getCharityPotUI();
      if (pot) await setCharityPotUI(potTakingNothing(pot));
    } catch { setState("failed"); return; }
    onStopped();
  };
  return <div role="status" className="flex flex-col gap-2 rounded-md border p-3 text-sm">
    <p>The Set-aside pot is hidden, but {name} still puts {formatCents(cents)} a month aside{fromPay ? " from your pay" : ""}{startsLater ? ` starting ${formatPeriodLabel(startsLater)}` : ""}, and your figures still count it.</p>
    <div><Button type="button" variant="outline" size="sm" disabled={state === "busy"} onClick={() => void stop()}>Also stop putting money aside</Button></div>
    {state === "failed" && <p className="text-destructive">Could not save. Try again.</p>}
  </div>;
}

/** What is still true while the Charity pot extra is off, read from the saved data each time. `failed` when a read had no answer. */
type CharityOffers = { pot: (PotStill & { startsLater: string | null }) | null; line: LineStill | null; failed?: true };

/**
 * While the Charity pot extra is off: if the pot still takes money, that; otherwise, if the Charity
 * budget line still plans money of its own from this month on, that. Read from what is saved, so the
 * screen says the same after a reload, after leaving and coming back, or after switching again.
 */
async function readCharityOffers(): Promise<CharityOffers> {
  // Either read failing offers nothing: an offer from half the answer could be the wrong one.
  try {
    const salary = await getSalarySettingsUI(await loadDb());
    const thisMonth = localDateIso().slice(0, 7);
    const takes = potStillTakes(salary, thisMonth);
    if (takes) return { pot: { cents: takes.cents, name: potLabel(salary.pot), fromPay: salary.pot?.kind === "percent", startsLater: takes.fromMonth > thisMonth ? takes.fromMonth : null }, line: null };
    return { pot: null, line: await readCharityLine() };
  } catch {
    return { pot: null, line: null, failed: true };
  }
}

// Registry reviewed: @shadcn/switch. Reuse the installed Switch, Card and Button.
export function FeatureChoices({ onStateChange, onChanged }: { onStateChange?: (blocked: boolean) => void; onChanged?: () => void }) {
  const extras = useHouseholdExtras();
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // The pot's name when the Charity pot extra is switched back on while the pot itself is stopped.
  const [potStopped, setPotStopped] = useState<string | null>(null);
  // While the Charity pot extra is off, what is still true, read again after each change.
  const [offers, setOffers] = useState<CharityOffers | null>(null);
  const [reads, setReads] = useState(0);
  // The pot's name once "Also stop putting money aside" has been pressed here.
  const [potJustStopped, setPotJustStopped] = useState<string | null>(null);
  useEffect(() => { onStateChange?.(pending > 0 || error !== null); }, [pending, error, onStateChange]);
  useEffect(() => {
    if (extras.charityPot) { setOffers(null); return; }
    let cancelled = false;
    void readCharityOffers().then((o) => { if (!cancelled) setOffers(o); });
    return () => { cancelled = true; };
  }, [extras.charityPot, reads]);
  const change = async (id: ExtraId, on: boolean) => {
    setPending((n) => n + 1); setError(null);
    try {
      if (id === "goals" || id === "whatif") await savePageLayout((current) => on ? showPage(current, id) : hidePage(current, id));
      else await saveHouseholdFeatures((current) => ({ ...current, [id]: on }));
      if (id === "charityPot") { setPotJustStopped(null); void checkPot(on); }
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save. Try again."); }
    finally { setPending((n) => n - 1); }
  };
  const checkPot = async (on: boolean) => {
    setPotStopped(null);
    if (!on) return;
    try {
      const pot = await getCharityPotUI();
      if (pot && !pot.on) setPotStopped(potLabel(pot));
    } catch {
      // No message: nothing about the pot changed.
    }
  };
  const potStoppedHere = () => {
    setPotJustStopped(offers?.pot?.name ?? null);
    setReads((n) => n + 1);
    onChanged?.();
  };
  const charityOff = !extras.charityPot;
  return <div className="flex flex-col gap-3">
    {(Object.keys(EXTRA_LABELS) as ExtraId[]).map((id) => <div key={id} className="flex items-center justify-between gap-3 text-sm">
      <div className="flex flex-col gap-0.5"><span>{EXTRA_LABELS[id]}</span><span id={`extra-${id}-about`} className="text-muted-foreground">{EXTRA_DESCRIPTIONS[id]}</span></div>
      <Switch aria-label={EXTRA_LABELS[id]} aria-describedby={`extra-${id}-about`} checked={extras[id]} disabled={pending > 0} onCheckedChange={(on) => void change(id, on)} />
    </div>)}
    {charityOff && potJustStopped && <p role="status" className="text-sm text-muted-foreground">{potJustStopped} now puts nothing aside. Its settings are kept for when you turn it back on.</p>}
    {charityOff && offers?.pot && <CharityStillOn {...offers.pot} onStopped={potStoppedHere} />}
    {charityOff && offers?.failed && <div role="alert" className="flex flex-col gap-2 text-sm">
      <p>Could not read your Charity pot or your Charity budget line, so nothing is offered here. Nothing was changed.</p>
      <div><Button type="button" variant="outline" size="sm" onClick={() => { setOffers(null); setReads((n) => n + 1); }}>Try again</Button></div>
    </div>}
    {charityOff && offers?.line && <CharityLineStill key={offers.line.stop.token} line={offers.line} onChanged={onChanged} />}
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
