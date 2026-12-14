// src/ui/transactions/HealthMarkCell.tsx -- the per-row HSA switch, "Counts toward <name>", on a
// deposit into the HSA or a medical payment. Off saves a "not for the HSA" mark: the row leaves the
// HSA's ledger and still counts wherever else it counted. The switch stays on the row either way,
// so the mark can be undone.
//
// Registries checked: searched @shadcn for "switch"; the installed Switch is the control, as in
// the charity pot's own cell (MaaserMarkCell).
import { Switch } from "@/components/ui/switch";

export default function HealthMarkCell({ counted, potName, onSave }: { counted: boolean; potName: string; onSave: (counted: boolean) => void }) {
  const label = `Counts toward ${potName}`;
  return (
    <label className="flex items-center gap-2 text-xs" title={label}>
      <Switch size="sm" checked={counted} onCheckedChange={(c: boolean) => onSave(c)} aria-label={label} />
      <span aria-hidden="true" className="truncate">{label}</span>
    </label>
  );
}
