import { useHouseholdExtras } from "../lib/household-features-store";
// src/ui/setup/FilingStep.tsx -- step 8: how to start filing. First a starting set (a starter pack;
// the standard US household one comes first), then how much of it to use: (a) its categories with its
// store rules, (b) the categories only, (c) the categories with its rules as a checklist. Skipping is
// (b), so the categories are always added.
// Registry search (ui-registries, 2026-12-02): a labeled drop-down is the app's own Select in
// src/components/ui/select.tsx; nothing in the registries is more specific, so none is added.
import { useEffect, useId, useMemo, useState, type JSX } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LIFESTYLE_GROUPS_MEANING } from "../../domain/lifestyle-groups";
import type { StarterFiling } from "../../domain/setup-progress";
import { STANDARD_PACK_ID, packRulesAsStarter, standardPack, type StarterPack } from "../../domain/starter-pack";
import { applyPackUI, getPackUI, listPacksUI, type PackSummaryUI } from "../lib/db-layout";
import { StarterRulesChecklist } from "./StarterRulesChecklist";
import { saveThen, StepActions } from "./StepActions";
import type { SetupStepProps } from "./steps";

/** How much of a starting set to use: the same three choices in setup and in Settings, Starter packs. */
export const FILING_CHOICES: { value: StarterFiling; label: string; detail: string }[] = [
  {
    value: "standard-rules",
    label: "Categories, with purchases at well-known stores filed for you",
    detail: "For example, a purchase at a national grocery chain goes under Groceries.",
  },
  { value: "categories-only", label: "Categories only", detail: "You file each purchase yourself." },
  { value: "checklist", label: "Categories, and I pick the stores", detail: "Tick the stores you use from a list." },
];

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The standard pack as the list shows it, for when the server's list cannot be read. */
export function standardSummary(): PackSummaryUI {
  const p = standardPack();
  return { id: p.id, name: p.name, description: p.description, builtIn: true, categoryCount: p.categories.length, ruleCount: p.rules.length, problem: null };
}

export default function FilingStep({ onDone, onSkip }: SetupStepProps): JSX.Element {
  const extras = useHouseholdExtras();
  const descriptionId = useId();
  const countsId = useId();
  const choicesId = useId();
  const [packs, setPacks] = useState<PackSummaryUI[]>(() => [standardSummary()]);
  const [packId, setPackId] = useState(STANDARD_PACK_ID);
  // Read the household's selected offering, including any new-household Charity omission.
  const [loaded, setLoaded] = useState<StarterPack | null>(null);
  const [choice, setChoice] = useState<StarterFiling>("standard-rules");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listPacksUI()
      .then((list) => {
        if (!live) return;
        const usable = list.filter((p) => p.problem === null);
        // The standard set always comes first, whatever order the server lists them in.
        const standard = usable.find((p) => p.id === STANDARD_PACK_ID) ?? standardSummary();
        setPacks([standard, ...usable.filter((p) => p.id !== STANDARD_PACK_ID)]);
      })
      .catch(() => { /* keep the standard pack alone */ });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    setLoaded(null);
    setError(null);
    getPackUI(packId, true)
      .then((p) => { if (live) setLoaded(p); })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : "Could not read that starting set."); });
    return () => { live = false; };
  }, [packId]);

  const summary = packs.find((p) => p.id === packId) ?? standardSummary();
  const hasRules = (loaded?.rules.length ?? summary.ruleCount) > 0;
  const choices = hasRules ? FILING_CHOICES : FILING_CHOICES.filter((c) => c.value === "categories-only");
  const effective: StarterFiling = choices.some((c) => c.value === choice) ? choice : "categories-only";
  const rules = useMemo(() => (loaded ? packRulesAsStarter(loaded) : []), [loaded]);

  // A skip is choice b: the categories only.
  const skip = () => void saveThen(() => applyPackUI(packId, "categories-only"), onSkip, setBusy, setError);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        How should the app start sorting your spending? Pick a starting set, then how much of it to use. You can rename, add or
        remove categories and rules later in Settings, Mappings.
      </p>
      <Card size="sm">
        <CardContent className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Starting set
            <Select
              value={packId}
              onValueChange={(v) => setPackId(v as string)}
              items={packs.map((p) => ({ value: p.id, label: p.name }))}
            >
              <SelectTrigger aria-label="Starting set" aria-describedby={`${descriptionId} ${countsId}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {packs.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <p id={descriptionId} className="text-sm text-muted-foreground">{summary.description}</p>
          <p id={countsId} className="text-sm text-muted-foreground">
            {loaded ? `${count(loaded.categories.length, "category", "categories")}, ${count(loaded.rules.length, "store rule", "store rules")}` : "Reading the choices for your household…"}
          </p>
          {extras.whatif && <p className="text-sm text-muted-foreground">
            {LIFESTYLE_GROUPS_MEANING} If this set has its own groups and you have not saved yours, its groups become yours, whichever filing choice you pick.
          </p>}
        </CardContent>
      </Card>
      <Card size="sm">
        <CardContent>
          <RadioGroup aria-label="How much of this starting set to use" value={effective} onValueChange={(v) => setChoice(v as StarterFiling)}>
            {choices.map((c) => (
              <label key={c.value} className="flex items-start gap-2 text-sm">
                <RadioGroupItem value={c.value} aria-label={c.label} aria-labelledby={`${choicesId}-${c.value}-label`} aria-describedby={`${choicesId}-${c.value}`} className="mt-0.5" />
                <span className="flex flex-col">
                  <span id={`${choicesId}-${c.value}-label`} className="font-medium">{c.label}</span>
                  <span id={`${choicesId}-${c.value}`} className="text-muted-foreground">{c.detail}</span>
                </span>
              </label>
            ))}
          </RadioGroup>
        </CardContent>
      </Card>
      {effective === "checklist" && loaded && (
        <StarterRulesChecklist
          rules={rules}
          onApply={async (ids) => { await applyPackUI(packId, ids.length === 0 ? "categories-only" : "checklist", ids.length === 0 ? undefined : ids); }}
          onApplied={onDone}
        />
      )}
      <StepActions
        nextLabel={effective === "checklist" ? "Next" : "Start filing this way"}
        // With the checklist, its own button saves; Next without it is a skip.
        onNext={effective === "checklist" ? skip : () => void saveThen(() => applyPackUI(packId, effective), onDone, setBusy, setError)}
        onSkip={effective === "checklist" ? undefined : skip}
        busy={busy || loaded === null}
        error={error}
      />
    </div>
  );
}
