// src/ui/GuideSettings.tsx -- Settings, Guide. One switch: whether "This page answers" shows on every
// screen. Backed by the shared store in
// src/ui/lib/guide-visibility.ts, the same store PageAnswers reads, so
// flipping it here is seen on every open screen at once.
//
// Registries checked: searched
// @shadcn-studio for "page header" and "toggle setting"; nothing beat the
// app's own installed @shadcn/switch + @shadcn/card, the same pair
// AccountsSection already uses for a single on/off preference
// (whether the partner's accounts count).
import { useState } from "react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

import { saveFirstSteps, useFirstSteps } from "./lib/first-steps-store";
import { setShowGuideLines, useShowGuideLines } from "./lib/guide-visibility";

export default function GuideSettings() {
  const show = useShowGuideLines();
  const [error, setError] = useState<string | null>(null);
  const steps = useFirstSteps();
  const [stepsError, setStepsError] = useState<string | null>(null);

  const handleChange = (checked: boolean) => {
    setError(null);
    setShowGuideLines(checked).catch(() => {
      setError("Could not save. Try again.");
    });
  };

  // Switching on also brings the card back after "Hide this".
  const handleSteps = (checked: boolean) => {
    setStepsError(null);
    saveFirstSteps((current) => ({ ...current, enabled: checked, dismissed: checked ? false : current.dismissed })).catch(() => {
      setStepsError("Could not save. Try again.");
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-heading text-base font-semibold">Guide</h2>
        <p className="text-sm text-muted-foreground">Should every page say what it answers?</p>
      </div>
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="text-base">Show the "This page answers" line</CardTitle>
              <CardDescription>
                Off hides the one-sentence line on every screen at once. The Help button and the
                Help section still explain each screen either way.
              </CardDescription>
            </div>
            <Switch
              checked={show}
              onCheckedChange={handleChange}
              aria-label='Show the "This page answers" line'
              aria-describedby={error ? "guide-lines-error" : undefined}
            />
          </div>
        </CardHeader>
        {error && (
          <CardContent>
            <p id="guide-lines-error" role="alert" className="text-sm text-destructive">{error}</p>
          </CardContent>
        )}
      </Card>
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="text-base">Show the first steps card</CardTitle>
              <CardDescription>
                A short list on the Dashboard of what to do first. It goes away by itself once every step is done.
              </CardDescription>
            </div>
            <Switch
              checked={steps.enabled && !steps.dismissed}
              onCheckedChange={handleSteps}
              aria-label="Show the first steps card"
              aria-describedby={stepsError ? "first-steps-error" : undefined}
            />
          </div>
        </CardHeader>
        {stepsError && (
          <CardContent>
            <p id="first-steps-error" role="alert" className="text-sm text-destructive">{stepsError}</p>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
