// src/ui/dashboard/FirstStepsCard.tsx -- the "First steps" card under the Dashboard's month bar (design 1D).
//
// Registries checked: searched for a checklist or onboarding card. @shadcn-studio, @shadcnblocks and
// @react-bits are not configured in this worktree (the search tool answered "Unknown registry"), so no
// registry item was compared. Used what the app already has: Card and Button from src/components/ui.
//
// It is not one of the reorderable Dashboard cards: it is drawn by the Dashboard itself, outside the
// layout, and has its own "Hide this". Each step ticks itself from the app's real state (worked out
// on the server, src/domain/first-steps.ts); nothing here ticks a step.
import { useEffect, useState } from "react";
import { CheckCircle2Icon, CircleIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { refreshFirstSteps, saveFirstSteps, useFirstSteps } from "../lib/first-steps-store";

export default function FirstStepsCard() {
  const view = useFirstSteps();
  const [error, setError] = useState<string | null>(null);
  // Coming back from a step's screen, read the ticks again.
  useEffect(() => refreshFirstSteps(), []);
  if (!view.show) return null;

  const hide = () => {
    setError(null);
    saveFirstSteps((current) => ({ ...current, dismissed: true, show: false })).catch(() => setError("Could not save. Try again."));
  };

  return (
    <Card data-testid="first-steps">
      <CardHeader>
        <CardTitle className="text-base">First steps</CardTitle>
        <p className="text-sm text-muted-foreground">{view.doneCount} of {view.steps.length} done</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ul className="flex flex-col gap-2">
          {view.steps.map((step) => (
            <li key={step.id} data-first-step={step.id} className="flex items-center gap-2 text-sm">
              {step.done ? (
                <CheckCircle2Icon className="size-4 shrink-0 text-primary" aria-label="Done" />
              ) : (
                <CircleIcon className="size-4 shrink-0 text-muted-foreground" aria-label="Not done yet" />
              )}
              <a href={step.href} className={"underline-offset-4 hover:underline " + (step.done ? "text-muted-foreground line-through" : "text-primary")}>
                {step.label}
              </a>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" size="sm" onClick={hide}>Hide this</Button>
          <span className="text-xs text-muted-foreground">You can bring this back under Settings, Guide.</span>
        </div>
      </CardContent>
    </Card>
  );
}
