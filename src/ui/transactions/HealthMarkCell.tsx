// src/ui/transactions/HealthMarkCell.tsx -- the per-row HSA switch, "Counts toward <name>", on a
// deposit into the HSA or a medical payment. Off saves a "not for the HSA" mark: the row leaves the
// HSA's ledger and still counts wherever else it counted. The switch stays on the row either way,
// so the mark can be undone.
//
// Registries checked: searched @shadcn for "switch"; the installed Switch is the control, as in
// the charity pot's own cell (MaaserMarkCell).
import { useState } from "react";

import { Switch } from "@/components/ui/switch";

export default function HealthMarkCell({ counted, potName, onSave }: { counted: boolean; potName: string; onSave: (counted: boolean) => Promise<void> }) {
  const label = `Counts toward ${potName}`;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (next: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await onSave(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  // One line only: the row is a fixed height, so a refusal takes the words' place and its full text rides in the title.
  return (
    <div className="flex items-center gap-2 text-xs">
      <label className="flex min-w-0 items-center gap-2" title={label}>
        <Switch size="sm" checked={counted} disabled={busy} onCheckedChange={(c: boolean) => void save(c)} aria-label={label} />
        {!error && <span aria-hidden="true" className="truncate">{label}</span>}
      </label>
      {error && <p role="alert" title={error} className="min-w-0 truncate text-destructive">{error}</p>}
    </div>
  );
}
