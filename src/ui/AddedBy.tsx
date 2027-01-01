// src/ui/AddedBy.tsx -- the line under a what-if or goal that says who added it and who last changed it.
// An extra: a read that fails or is still on its way shows nothing and holds nothing up.
// App-specific business UI wired to the user's data, so no registry search.
import { useCallback, useEffect, useRef, useState } from "react";

import { addedByText } from "../domain/history";
import { getHistoryNamesUI, type HistoryNamesAnswer } from "./lib/db-history";
import { useHouseholdFeatures } from "./lib/household-features-store";
import { useRefetchOnFocus } from "./lib/useRefetchOnFocus";

/** The names, read when the screen opens, when the window is returned to, and on `reload()` after a save. */
export function useHistoryNames(load: typeof getHistoryNamesUI = getHistoryNamesUI) {
  const partnerOn = useHouseholdFeatures().partner;
  const [answer, setAnswer] = useState<HistoryNamesAnswer | null>(null);
  const loader = useRef(load);
  const newest = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++newest.current;
    const next = await loader.current().catch(() => null);
    if (mine === newest.current) setAnswer(next);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);
  useRefetchOnFocus(reload);

  const textFor = (kind: "goal" | "what-if", id: string): string | null =>
    partnerOn ? addedByText(answer?.names?.[`${kind}:${id}`], answer?.household ?? null, new Date()) : null;

  return { textFor, reload };
}

export function AddedByLine({ text }: { text?: string | null }) {
  return text ? <p className="min-w-0 text-sm break-words text-muted-foreground">{text}</p> : null;
}
