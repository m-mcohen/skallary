// src/ui/setup/SetupInterview.tsx -- the first-run interview.
// One step at a time down the left-hand list; feature confirmation and the household are required; every other step
// has Skip. Each answer is saved as it is given, so a reload picks up where it stopped. The end
// makes this year's budget and opens Set up budget on it.
//
// @shadcn has
// none; @shadcn-studio stepper-09 (a vertical list of numbered steps beside the step's panel) is
// the pattern used here. It needs a new package (@stepperize/react) and makes every step a
// freely clickable tab, so the list is drawn with the app's own tokens and Button instead.
import { useEffect, useRef, useState, type JSX } from "react";
import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { resumeStep, type SetupProgress, type SetupStepId } from "../../domain/setup-progress";
import { finishSetupUI, getSetupProgressUI, setSetupStepUI } from "../lib/db-setup";
import { beginFirstStepsUI } from "../lib/db-layout";
import { navigate } from "../shell/router";
import { registeredSteps, SETUP_REGISTRY } from "./steps";
import { householdExtras } from "../../domain/household-features";
import { getHouseholdFeaturesUI, getPageLayoutUI } from "../lib/db-layout";
import { useHouseholdExtras } from "../lib/household-features-store";

type Where = SetupStepId | "finish";

/** How long finishing waits for the optional first-steps request before making the budget anyway. */
export const FIRST_STEPS_WAIT_MS = 5000;

export default function SetupInterview({ startAt, onFinished, firstRun = false }: { startAt?: SetupStepId; onFinished?: () => void; firstRun?: boolean }): JSX.Element {
  const extras = useHouseholdExtras();
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  const [where, setWhere] = useState<Where | null>(null);
  // Opened from a "Set this up" link after the interview ended: one step, then back to the app.
  const [revisit, setRevisit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enrollmentNote, setEnrollmentNote] = useState<string | null>(null);

  // A true first run (setup not finished) switches the Dashboard's first steps card on. A finished
  // household that reopens the interview at #/setup also arrives without a start step, so the start
  // step is not the signal: the shell says whether this is a first run. It is asked for at once; if
  // that fails, answers and the finish retry without blocking setup. An announced note explains recovery.
  // The server decides: it switches the card on only for a household with no data yet.
  const begun = useRef(false);
  // One request at a time: a second ask while one is under way joins it rather than starting another.
  const pending = useRef<Promise<void> | null>(null);
  // Set once finish has started; no new request starts after that.
  const finishing = useRef(false);
  const begin = (): Promise<void> => {
    if (pending.current) return pending.current;
    if (!firstRun || begun.current || finishing.current) return Promise.resolve();
    const attempt = (async () => {
      try {
        await beginFirstStepsUI();
        begun.current = true;
        setEnrollmentNote(null);
      } catch {
        setEnrollmentNote("The first steps card could not be switched on. You can switch it on in Settings, Guide.");
      } finally {
        pending.current = null;
      }
    })();
    pending.current = attempt;
    return attempt;
  };
  useEffect(() => {
    begin().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstRun]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getSetupProgressUI(), getHouseholdFeaturesUI(), getPageLayoutUI()])
      .then(([p, features, pages]) => {
        if (cancelled) return;
        setProgress(p);
        setRevisit(Boolean(p.finishedAt) && startAt !== undefined);
        const ids = registeredSteps(householdExtras(features, pages), p);
        setWhere(!p.finishedAt && p.features !== "done" ? "features" : startAt === "features" && p.finishedAt ? resumeStep(p, ids) ?? "finish" : startAt ?? resumeStep(p, ids) ?? "finish");
      }).catch(() => { if (!cancelled) setError("Could not read setup. Check that the app is running, then reload."); });
    return () => {
      cancelled = true;
    };
  }, [startAt]);

  const backToApp = () => {
    navigate({ section: "settings", tab: "household" });
    onFinished?.();
  };

  const answer = async (id: SetupStepId, state: "done" | "skipped") => {
    setError(null);
    void begin();
    try {
      setProgress(await setSetupStepUI(id, state));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That step could not be saved.");
      return;
    }
    if (revisit) return backToApp();
    const ids = registeredSteps(extras, progress ?? {});
    setWhere(ids[ids.indexOf(id) + 1] ?? "finish");
  };

  const finish = async () => {
    setBusy(true);
    setError(null);
    // The first-steps request settles first (it never throws), so it does not land after the budget is
    // made. It is optional, so a request that stalls is waited for only so long; the server ignores one
    // that arrives once setup is finished.
    const settling = begin();
    finishing.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([settling, new Promise<void>((resolve) => { timer = setTimeout(resolve, FIRST_STEPS_WAIT_MS); })]);
    clearTimeout(timer);
    try {
      await finishSetupUI();
      // Budget, Set up budget, on the budget just made.
      window.location.hash = "#/budget/month?setup=1";
      onFinished?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The budget could not be made.");
      finishing.current = false;
      setBusy(false);
    }
  };

  if (!progress || !where) return <div className="min-h-svh bg-background">{error && <p role="alert">{error}</p>}</div>;
  const activeIds = registeredSteps(extras, progress);
  const visibleSteps = SETUP_REGISTRY.filter((s) => activeIds.includes(s.id));
  const disabledStep = where !== "finish" && !activeIds.includes(where);
  const requiredDone = Boolean(progress.finishedAt) || (progress.features === "done" && progress.household === "done");
  const step = where === "finish" ? null : SETUP_REGISTRY.find((s) => s.id === where) ?? null;
  const skipped = visibleSteps.filter((s) => progress[s.id] === "skipped");

  return (
    <div className="min-h-svh bg-background text-foreground">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 md:flex-row md:gap-section md:px-section">
        <aside className="flex flex-col gap-4 md:w-60 md:shrink-0">
          <div>
            <h1 className="text-xl font-semibold">Set up your household</h1>
            <p className="text-sm text-muted-foreground">Confirm your features and save your name to begin. You can come back to any step later.</p>
          </div>
          <ol aria-label="Set-up steps" className="flex flex-col gap-1">
            {visibleSteps.map((s, i) => {
              const state = progress[s.id];
              const current = s.id === where;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-current={current ? "step" : undefined}
                    disabled={!requiredDone || revisit || busy}
                    onClick={() => setWhere(s.id)}
                    className={
                      "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors disabled:cursor-default " +
                      (current ? "bg-muted font-medium text-foreground" : "text-muted-foreground enabled:hover:text-foreground")
                    }
                  >
                    <span
                      aria-hidden="true"
                      className={
                        "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs " +
                        (state === "done" ? "border-primary bg-primary text-primary-foreground" : current ? "border-primary" : "border-border")
                      }
                    >
                      {state === "done" ? <CheckIcon className="size-3.5" /> : i + 1}
                    </span>
                    <span className="flex-1">{s.title}</span>
                    {state === "skipped" && <span className="text-xs text-muted-foreground">Skipped</span>}
                  </button>
                </li>
              );
            })}
            <li>
              <button
                type="button"
                aria-current={where === "finish" ? "step" : undefined}
                disabled={!requiredDone || revisit || busy}
                onClick={() => setWhere("finish")}
                className={
                  "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors disabled:cursor-default " +
                  (where === "finish" ? "bg-muted font-medium text-foreground" : "text-muted-foreground enabled:hover:text-foreground")
                }
              >
                <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-xs">
                  {visibleSteps.length + 1}
                </span>
                <span className="flex-1">Your first budget</span>
              </button>
            </li>
          </ol>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col gap-4">
          {enrollmentNote && <p role="status" className="text-sm text-muted-foreground">{enrollmentNote}</p>}
          {disabledStep ? <p className="text-sm">This feature is off. <a href="#/settings/layout" className="underline">Turn it on in Settings, Pages and layout.</a></p> : step ? (
            <>
              <h2 className="text-lg font-semibold">{step.title}</h2>
              <step.Component
                key={step.id}
                onDone={() => void answer(step.id, "done")}
                onSkip={() => (step.required ? undefined : void answer(step.id, "skipped"))}
              />
              {revisit && (
                <div>
                  <Button variant="ghost" onClick={backToApp}>Back to the app</Button>
                </div>
              )}
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold">Your first budget</h2>
              <Card size="sm">
                <CardContent className="flex flex-col gap-3 text-sm">
                  <p>
                    Next the app makes this year's budget and opens Set up budget, where you type an amount for each
                    category. Any history your banks sent is used to suggest amounts.
                  </p>
                  {skipped.length > 0 && (
                    <p className="text-muted-foreground">
                      You skipped: {skipped.map((s) => s.title.toLowerCase()).join(", ")}. Settings, Household lists them, and
                      any screen that needs one says so.
                    </p>
                  )}
                </CardContent>
              </Card>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <div>
                <Button disabled={busy} onClick={() => void finish()}>Make this year's budget</Button>
              </div>
            </>
          )}
          {step && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </main>
      </div>
    </div>
  );
}
