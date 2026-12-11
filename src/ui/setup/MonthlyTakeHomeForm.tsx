import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCentsNoSymbol, parseDollarsToCents } from "../../domain/money";
import { currentSalaryProblem, type CurrentSalary } from "../../domain/income";
import { localDateIso } from "../../domain/period";
import { api } from "../lib/db";
import type { SalaryAssumptions } from "../../domain/salary";
import { rememberSalaryForHelp } from "../../help/household-words";
import { futureSalaryNote, futureSalarySetupNote } from "../../domain/salary-guidance";
export const saveMonthlyTakeHomeUI = (input: { currentSalary: Extract<CurrentSalary, { kind: "take-home" }> }) =>
  api<void>("/settings/income", { method: "POST", body: JSON.stringify(input) });
export default function MonthlyTakeHomeForm({ today = localDateIso(new Date()), onSaved, inSetup = false }: { today?: string; onSaved?: () => void; inSetup?: boolean }) {
  const [salary, setSalary] = useState<CurrentSalary | null>(null);
  const [amount, setAmount] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<SalaryAssumptions>("/settings/salary").then((value) => {
      if (!live) return;
      const s = value.currentSalary ?? null;
      rememberSalaryForHelp(s);
      setSalary(s);
      if (s?.kind === "take-home") setAmount(formatCentsNoSymbol(s.monthlyCents));
      setLoaded(true);
    }).catch(() => { if (live) setError("Could not read your saved pay. Try reloading."); });
    return () => { live = false; };
  }, []);
  const save = async () => {
    setError(null); setSaved(false); setBusy(true);
    try {
      // Pay already coming in: a first save counts it from this month; a saved start month is kept.
      const currentSalary = { kind: "take-home" as const, monthlyCents: parseDollarsToCents(amount), fromPeriod: salary?.fromPeriod ?? today.slice(0, 7) };
      const problem = currentSalaryProblem(currentSalary);
      if (problem) throw new Error(problem);
      await saveMonthlyTakeHomeUI({ currentSalary }); setSaved(true); onSaved?.();
    } catch (e) { setError(e instanceof Error ? e.message : "Type your monthly take-home pay in dollars."); }
    finally { setBusy(false); }
  };
  if (salary?.kind === "gross") return <p className="text-sm text-muted-foreground">Your saved salary, taxes and benefits still count. To edit them, turn Tax estimate on in <a href="#/settings/layout" className="underline">Settings, Pages and layout</a>.</p>;
  return <div className="flex flex-col gap-3">
    <label className="flex flex-col gap-1 text-sm">Monthly take-home pay<Input aria-label="Monthly take-home pay" inputMode="decimal" disabled={!loaded || busy} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
    {salary && futureSalaryNote(salary.fromPeriod, today) && <p data-testid="salary-future-note" className="text-xs text-muted-foreground">{inSetup ? futureSalarySetupNote(salary.fromPeriod, today) : futureSalaryNote(salary.fromPeriod, today)}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {saved && <p role="status" className="text-sm text-muted-foreground">Saved.</p>}
    <div><Button disabled={!loaded || busy} onClick={() => void save()}>Save</Button></div>
  </div>;
}
