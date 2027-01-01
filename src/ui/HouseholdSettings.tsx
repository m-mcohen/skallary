// src/ui/HouseholdSettings.tsx -- Settings, Household: the household's names,
// editable, and the "Still to set up" list, each item a link back into the interview at its step.
// The names form is also used in the interview. The app's own Card, Input, Checkbox and
// Button only.
import { useEffect, useState, type JSX } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { stillToSetUp, type SetupProgress } from "../domain/setup-progress";
import { getHouseholdUI, getIncludePartnerUI, getSetupProgressUI, setHouseholdUI, setIncludePartnerUI } from "./lib/db-setup";
import { SETUP_REGISTRY, registeredSteps } from "./setup/steps";
import { useHouseholdFeatures, useHouseholdExtras } from "./lib/household-features-store";

/**
 * The two names (the partner's blank for none); with a partner, whether their own accounts count.
 * `setup`: in the interview, where the person typing is the one being named. In Settings the partner
 * reads the form too, so the labels there do not say "your".
 */
export function HouseholdForm({ saveLabel = "Save", onSaved, partnerEnabled, setup = false }: { saveLabel?: string; onSaved?: () => void; partnerEnabled?: boolean; setup?: boolean }): JSX.Element {
  const features = useHouseholdFeatures();
  const showPartner = partnerEnabled ?? features.partner;
  const [you, setYou] = useState("");
  const [partner, setPartner] = useState("");
  const [includePartner, setIncludePartner] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getHouseholdUI()
      .then((h) => {
        if (cancelled || !h) return;
        setYou(h.youName);
        setPartner(h.partnerName ?? "");
      })
      .catch(() => {});
    getIncludePartnerUI()
      .then((on) => {
        if (!cancelled) setIncludePartner(on);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    if (you.trim() === "") {
      setError(setup ? "Type your name." : "Type the account owner's name.");
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const partnerName = partner.trim() === "" ? null : partner.trim();
      await setHouseholdUI({ youName: you.trim(), partnerName });
      // Written every time, so the setting is never left to its default.
      if (showPartner) await setIncludePartnerUI(partnerName === null ? true : includePartner);
      setSaved(true);
      setBusy(false);
      onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The names could not be saved.");
      setBusy(false);
    }
  };

  const partnerName = partner.trim();
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          {setup ? "Your name" : "Account owner's name"}
          <Input className="max-w-xs" autoComplete="off" value={you} onChange={(e) => setYou(e.target.value)} />
        </label>
        {showPartner && <label className="flex flex-col gap-1 text-sm font-medium">
          {setup ? "Your partner's name" : "Partner's name"}
          <Input className="max-w-xs" autoComplete="off" value={partner} onChange={(e) => setPartner(e.target.value)} />
          <span className="text-xs font-normal text-muted-foreground">{setup ? "Leave this blank if it is just you." : "Leave this blank if there is no partner."}</span>
        </label>}
        {showPartner && partnerName !== "" && (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={includePartner} onCheckedChange={(c: boolean) => setIncludePartner(c)} />
            Count {partnerName}'s own accounts in the household's money
          </label>
        )}
        <p className="text-sm text-muted-foreground">
          {showPartner
            ? "The first name is the person who set up Skallary, whoever is typing. Both names label the History."
            : "This name is for the person who set up Skallary, whoever is typing. It labels the History."}
        </p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {saved && !onSaved && <p role="status" className="text-sm text-muted-foreground">Saved.</p>}
        <div>
          <Button disabled={busy} onClick={() => void save()}>{saveLabel}</Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function HouseholdSettings(): JSX.Element {
  const extras = useHouseholdExtras();
  const [progress, setProgress] = useState<SetupProgress | null>(null);

  useEffect(() => {
    getSetupProgressUI().then(setProgress).catch(() => setProgress(null));
  }, []);

  const left = progress ? stillToSetUp(progress, registeredSteps(extras, progress)) : [];
  return (
    <div className="flex flex-col gap-4">
      <HouseholdForm />
      <Card size="sm">
        <CardHeader>
          <CardTitle className="text-base">Still to set up</CardTitle>
          <CardDescription>Steps you skipped or have not reached.</CardDescription>
        </CardHeader>
        <CardContent>
          {progress === null ? null : left.length === 0 ? (
            <p className="text-sm text-muted-foreground">Everything is set up.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {left.map((id) => {
                const step = SETUP_REGISTRY.find((s) => s.id === id)!;
                return (
                  <li key={id} className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="flex-1">{step.title}</span>
                    <a className={buttonVariants({ size: "sm", variant: "outline" })} href={`#/setup/${id}`}>
                      Set this up
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
