import { useState } from "react";
import { FeatureChoices } from "../HouseholdFeaturesSettings";
import { saveHouseholdFeatures } from "../lib/household-features-store";
import { savePageLayout } from "../lib/page-layout-store";
import { saveThen, StepActions } from "./StepActions";
import type { SetupStepProps } from "./steps";
export default function FeaturesStep({ onDone }: SetupStepProps) {
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return <div className="flex flex-col gap-4">
    <p className="text-sm text-muted-foreground">Choose what you want to use. You can change these choices later in Settings, Pages and layout.</p>
    <FeatureChoices onStateChange={setBlocked} />
    <StepActions busy={busy || blocked} error={error} onNext={() => void saveThen(async () => {
      await saveHouseholdFeatures((current) => current);
      await savePageLayout((current) => current);
    }, onDone, setBusy, setError)} />
  </div>;
}
