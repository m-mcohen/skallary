// src/ui/setup/StarterRulesChecklist.tsx -- choice c of the filing step: the chosen starting set's
// categories plus only the store rules the person ticks. Each row is a national merchant and the
// category its purchases go under. Nothing is written until the button is pressed.
// The app's own card, checkbox and button components only.
import { useMemo, useState, type JSX } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { StarterRule } from "../../domain/starter-set";

/** One row per merchant and destination; alternate spellings share a checkbox. */
interface Row { key: string; name: string; category: string; ids: string[] }

function merchantRows(rules: StarterRule[]): Row[] {
  const rows = new Map<string, Row>();
  for (const r of rules) {
    const key = JSON.stringify([r.name, r.planningCategory]);
    const row = rows.get(key) ?? { key, name: r.name, category: r.planningCategory, ids: [] };
    row.ids.push(r.id);
    rows.set(key, row);
  }
  return [...rows.values()];
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function StarterRulesChecklist({ rules, onApply, onApplied, buttonLabel, onTickedChange }: {
  rules: StarterRule[];
  /** Called whenever the ticks change, so a preview of the old ticks can be cleared. */
  onTickedChange?: () => void;
  /** The button's words for this many ticked stores; setup's own words when left out. */
  buttonLabel?: (ticked: number) => string;
  /** Saves the ticked rules' ids (an empty list is the categories only). A failure shows here. */
  onApply(ruleIds: string[]): Promise<void>;
  onApplied(): void;
}): JSX.Element {
  const rows = useMemo(() => merchantRows(rules), [rules]);
  const byCategory = useMemo(() => {
    const groups = new Map<string, Row[]>();
    for (const row of rows) groups.set(row.category, [...(groups.get(row.category) ?? []), row]);
    return [...groups.entries()];
  }, [rows]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const retick = (next: (t: Set<string>) => Set<string>) => { setTicked(next); onTickedChange?.(); };
  const toggle = (name: string, on: boolean) =>
    retick((t) => { const next = new Set(t); if (on) next.add(name); else next.delete(name); return next; });

  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      await onApply(rows.filter((r) => ticked.has(r.key)).flatMap((r) => r.ids));
      onApplied();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start filing.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Pick the stores you use</CardTitle>
        <CardDescription>
          Tick a store and its purchases are filed for you under the category shown. The starting set's
          categories are added either way. You can change any of this later.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => retick(() => new Set(rows.map((r) => r.key)))}>Tick all</Button>
          <Button size="sm" variant="outline" onClick={() => retick(() => new Set())}>Clear</Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {byCategory.map(([category, merchants]) => (
            <fieldset key={category} className="flex flex-col gap-1.5 rounded-lg border bg-background p-3">
              <legend className="px-1 text-sm font-medium">{category}</legend>
              {merchants.map((m) => (
                <label key={m.name} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={ticked.has(m.key)} onCheckedChange={(c: boolean) => toggle(m.key, c)} />
                  {m.name}
                </label>
              ))}
            </fieldset>
          ))}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div>
          <Button disabled={busy} onClick={() => void apply()}>
            {buttonLabel ? buttonLabel(ticked.size) : ticked.size === 0 ? "Add the categories only" : `File ${count(ticked.size, "store", "stores")} this way`}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
