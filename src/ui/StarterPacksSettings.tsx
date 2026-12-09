// src/ui/StarterPacksSettings.tsx -- Settings, Starter packs: add a starter pack's categories and store
// rules after setup. The same choices as setup's filing step (src/ui/setup/FilingStep.tsx): a starting
// set, then how much of it to use. A preview names what it would add before anything changes; Add asks
// first. A pack only ever adds: nothing is removed or renamed. With the Charity pot off, the server
// leaves Charity out of both the preview and the apply.
// Registry check (ui-registries): the app's own Card, Select, RadioGroup, Button and the shared
// ConfirmDialog (alert dialog) cover this screen; nothing new is added.
import { useEffect, useId, useMemo, useRef, useState, type JSX } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { StarterFiling } from "../domain/setup-progress";
import { PACK_WHERE_TO_FIND, STANDARD_PACK_ID, packOutcomeWords, packRulesAsStarter, type StarterPack } from "../domain/starter-pack";
import { useConfirm } from "./ConfirmDialog";
import { applyPackUI, getPackUI, listPacksUI, previewPackUI, type PackOutcomeUI, type PackSummaryUI } from "./lib/db-layout";
import { FILING_CHOICES, standardSummary } from "./setup/FilingStep";
import { StarterRulesChecklist } from "./setup/StarterRulesChecklist";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What was previewed, exactly as Add will send it: a change of pack, choice or ticks clears it. */
interface Preview { key: string; packId: string; how: StarterFiling; outcome: PackOutcomeUI; ruleIds?: string[] }

export default function StarterPacksSettings({ onChanged }: { onChanged?: () => void }): JSX.Element {
  const confirm = useConfirm();
  const choicesId = useId();
  const [packs, setPacks] = useState<PackSummaryUI[]>(() => [standardSummary()]);
  const [unusable, setUnusable] = useState<PackSummaryUI[]>([]);
  const [packId, setPackId] = useState(STANDARD_PACK_ID);
  const [loaded, setLoaded] = useState<StarterPack | null>(null);
  const [choice, setChoice] = useState<StarterFiling>("standard-rules");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bumped on any change of pack, choice or ticks, so a preview still on its way for the old ones is dropped.
  const generation = useRef(0);

  useEffect(() => {
    let live = true;
    listPacksUI()
      .then((list) => {
        if (!live) return;
        const usable = list.filter((p) => p.problem === null);
        const standard = usable.find((p) => p.id === STANDARD_PACK_ID) ?? standardSummary();
        setPacks([standard, ...usable.filter((p) => p.id !== STANDARD_PACK_ID)]);
        setUnusable(list.filter((p) => p.problem !== null));
      })
      .catch(() => { /* keep the standard pack alone */ });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    let live = true;
    setLoaded(null);
    getPackUI(packId, true)
      .then((p) => { if (live) setLoaded(p); })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : "Could not read that starter pack."); });
    return () => { live = false; };
  }, [packId]);

  const summary = packs.find((p) => p.id === packId) ?? standardSummary();
  const hasRules = (loaded?.rules.length ?? summary.ruleCount) > 0;
  const choices = hasRules ? FILING_CHOICES : FILING_CHOICES.filter((c) => c.value === "categories-only");
  const effective: StarterFiling = choices.some((c) => c.value === choice) ? choice : "categories-only";
  const rules = useMemo(() => (loaded ? packRulesAsStarter(loaded) : []), [loaded]);
  const key = `${packId}|${effective}`;

  const runPreview = async (ruleIds?: string[]) => {
    setError(null); setDone(null);
    const asked = generation.current;
    // With the checklist, ticking no store is the categories only, as in setup.
    const how: StarterFiling = effective === "checklist" && !ruleIds?.length ? "categories-only" : effective;
    const outcome = await previewPackUI(packId, how, how === "checklist" ? ruleIds : undefined);
    if (asked === generation.current) setPreview({ key, packId, how, outcome, ruleIds: how === "checklist" ? ruleIds : undefined });
  };
  const ticksChanged = () => { generation.current += 1; setPreview(null); };

  // The two whole-pack choices preview at once; the checklist previews when its button is pressed.
  useEffect(() => {
    generation.current += 1;
    setPreview(null);
    if (effective === "checklist") return;
    let live = true;
    previewPackUI(packId, effective)
      .then((outcome) => { if (live) setPreview({ key, packId, how: effective, outcome }); })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : "Could not preview that starter pack."); });
    return () => { live = false; };
  }, [packId, effective, key]);

  const shown = preview && preview.key === key ? preview : null;
  const nothingNew = !!shown && shown.outcome.categoriesAdded === 0 && shown.outcome.rulesAdded === 0 && shown.outcome.groups !== "saved";

  const apply = async (p: Preview) => {
    setBusy(true); setError(null);
    try {
      const result = await applyPackUI(p.packId, p.how, p.ruleIds);
      const added = result.categoriesAdded > 0 || result.rulesAdded > 0;
      setDone([`Added from "${summary.name}".`, ...packOutcomeWords(result, true), ...(result.note ? [result.note] : []), ...(added ? [PACK_WHERE_TO_FIND] : [])]);
      setPreview(null);
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add from that starter pack.");
    } finally {
      setBusy(false);
    }
  };

  const ask = (p: Preview) => confirm.ask({
    title: `Add from "${summary.name}"?`,
    description: [...packOutcomeWords(p.outcome, false), ...(p.outcome.note ? [p.outcome.note] : []), "Nothing you have is removed or renamed.", PACK_WHERE_TO_FIND].join(" "),
    confirmLabel: "Add",
    onConfirm: () => void apply(p),
  });

  return (
    <div className="flex flex-col gap-4">
      {confirm.dialog}
      <Card>
        <CardHeader>
          <CardTitle>Starter packs</CardTitle>
          <CardDescription>
            Add a starter pack's categories, and rules that file purchases at well-known stores for you. You see what it would add
            first, and nothing changes until you press Add and confirm. Nothing you have is removed or renamed.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Starter pack
            <Select value={packId} onValueChange={(v) => setPackId(v as string)} items={packs.map((p) => ({ value: p.id, label: p.name }))}>
              <SelectTrigger aria-label="Starter pack"><SelectValue /></SelectTrigger>
              <SelectContent>
                {packs.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          <p className="text-sm text-muted-foreground">{summary.description}</p>
          {unusable.map((p) => <p key={p.id} className="text-sm text-muted-foreground">{p.name} cannot be used: {p.problem}</p>)}
          <RadioGroup aria-label="How much of this starter pack to use" value={effective} onValueChange={(v) => setChoice(v as StarterFiling)}>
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
          buttonLabel={(n) => (n === 0 ? "See what the categories only would add" : `See what ${count(n, "store", "stores")} would add`)}
          onApply={(ids) => runPreview(ids)}
          onApplied={() => {}}
          onTickedChange={ticksChanged}
        />
      )}
      {shown && (
        <Card>
          <CardHeader><CardTitle className="text-base">What it would add</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {packOutcomeWords(shown.outcome, false).map((line) => <p key={line}>{line}</p>)}
            {shown.outcome.note && <p className="text-muted-foreground">{shown.outcome.note}</p>}
            <div>
              <Button disabled={busy || nothingNew} onClick={() => ask(shown)}>Add from this pack</Button>
            </div>
            {nothingNew && <p className="text-muted-foreground">There is nothing new to add from this pack.</p>}
          </CardContent>
        </Card>
      )}
      {done && <div role="status" className="flex flex-col gap-1 text-sm">{done.map((line) => <p key={line}>{line}</p>)}</div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
