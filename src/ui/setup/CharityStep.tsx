// src/ui/setup/CharityStep.tsx -- step 4, the set-aside pot: the Charity and HSA cards from Settings,
// Salary, each off unless switched on. The step's id stays "charity" (it is stored in setup progress).
import type { JSX } from "react";
import CharityPotSettings, { type CharityPotDataLayer } from "../CharityPotSettings";
import { StepActions } from "./StepActions";
import { SET_ASIDE_POT_LINE } from "../SetAsidePotHeading";
import type { SetupStepProps } from "./steps";

export default function CharityStep({ onDone, onSkip, dataLayer }: SetupStepProps & { dataLayer?: Partial<CharityPotDataLayer> }): JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {SET_ASIDE_POT_LINE} If you do, switch on the kind you have and fill it in. If not, press Next.
      </p>
      <CharityPotSettings dataLayer={dataLayer} />
      <StepActions onNext={onDone} onSkip={onSkip} />
    </div>
  );
}
