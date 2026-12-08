import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { EXTRA_DESCRIPTIONS, EXTRA_LABELS, type ExtraId } from "../domain/household-features";
import { hidePage, showPage } from "../domain/page-layout";
import { saveHouseholdFeatures, useHouseholdExtras } from "./lib/household-features-store";
import { savePageLayout } from "./lib/page-layout-store";

// Registry reviewed: @shadcn/switch. Reuse the installed Switch, Card and Button.
export function FeatureChoices({ onStateChange }: { onStateChange?: (blocked: boolean) => void }) {
  const extras = useHouseholdExtras();
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { onStateChange?.(pending > 0 || error !== null); }, [pending, error, onStateChange]);
  const change = async (id: ExtraId, on: boolean) => {
    setPending((n) => n + 1); setError(null);
    try {
      if (id === "goals" || id === "whatif") await savePageLayout((current) => on ? showPage(current, id) : hidePage(current, id));
      else await saveHouseholdFeatures((current) => ({ ...current, [id]: on }));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save. Try again."); }
    finally { setPending((n) => n - 1); }
  };
  return <div className="flex flex-col gap-3">
    {(Object.keys(EXTRA_LABELS) as ExtraId[]).map((id) => <div key={id} className="flex items-center justify-between gap-3 text-sm">
      <div className="flex flex-col gap-0.5"><span>{EXTRA_LABELS[id]}</span><span id={`extra-${id}-about`} className="text-muted-foreground">{EXTRA_DESCRIPTIONS[id]}</span></div>
      <Switch aria-label={EXTRA_LABELS[id]} aria-describedby={`extra-${id}-about`} checked={extras[id]} disabled={pending > 0} onCheckedChange={(on) => void change(id, on)} />
    </div>)}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
export default function HouseholdFeaturesSettings() {
  return <Card><CardHeader><CardTitle>Features</CardTitle></CardHeader><CardContent className="flex flex-col gap-4">
    <p className="text-sm text-muted-foreground">Choose the extras you want to see. Switching one off keeps its saved data and every figure. You can restore it here.</p>
    <FeatureChoices />
  </CardContent></Card>;
}
