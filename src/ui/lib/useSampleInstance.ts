// src/ui/lib/useSampleInstance.ts
//
// Whether this copy of the app runs on sample data, and whether that sample is the setup
// walk-through (GET /api/instance). Asked once per page and shared: the answer cannot change
// while the server runs. Anything unreadable reads as "not the sample", so a real app never
// loses a control because of a failed read; the server refuses bank routes on sample data by
// itself, and the sample bank everywhere but the walk-through.
import { useEffect, useState } from "react";

import { getInstanceUI } from "./db";

/** What the Sync button and Bank connection say on sample data. */
export const SAMPLE_NO_BANK_SHORT = "This is sample data. It cannot be linked to a bank.";

export interface Instance {
  sample: boolean;
  /** A sample built for the setup walk-through: its bank step offers the sample bank. */
  walkthrough: boolean;
}

const NOT_SAMPLE: Instance = { sample: false, walkthrough: false };

let asked: Promise<Instance> | null = null;

function askOnce(): Promise<Instance> {
  return (asked ??= getInstanceUI().then(
    (r) => ({ sample: r?.sample === true, walkthrough: r?.sample === true && r?.walkthrough === true }),
    () => NOT_SAMPLE,
  ));
}

/** Whether this copy runs on sample data, and whether it is the walk-through. */
export function useInstance(): Instance {
  const [instance, setInstance] = useState<Instance>(NOT_SAMPLE);
  useEffect(() => {
    let cancelled = false;
    void askOnce().then((i) => {
      if (!cancelled) setInstance(i);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return instance;
}

export function useSampleInstance(): boolean {
  return useInstance().sample;
}
