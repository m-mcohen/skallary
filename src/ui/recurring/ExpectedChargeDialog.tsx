// src/ui/recurring/ExpectedChargeDialog.tsx -- change a charge the household expects (Recurring: Monthly,
// "Charges you expect", Edit). The same fields as "Not in my spending yet", without How often: an expected
// charge is monthly. A first payment that has passed may stay as it is; a new one must be today or later.
// Nothing is saved until Save; a refusal keeps the dialog open with its reason.
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import { firstPaymentOf, type ExpectedCharge } from "../../domain/expected-charges";
import { formatCentsPlain } from "../../domain/money";
import { updateExpectedChargeUI, type ExpectedChargeInput } from "../lib/db-expected";
import { LineAndAccount } from "./AddRecurringCharge";
import { checkExpectedForm, type ExpectedFormValues } from "./add-recurring-words";

export default function ExpectedChargeDialog({ charge, lines, accounts, today, onClose, onSaved, update = updateExpectedChargeUI }: {
  charge: ExpectedCharge;
  /** The budget's spending lines; the charge's own line is always offered. */
  lines: string[];
  accounts: { id: string; name: string }[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
  update?: (id: number, input: ExpectedChargeInput) => Promise<unknown>;
}) {
  const first = firstPaymentOf(charge);
  const [values, setValues] = useState<ExpectedFormValues>({
    name: charge.label,
    amount: formatCentsPlain(charge.amountCents),
    line: charge.planningCategory,
    accountId: charge.accountId ?? "",
    firstPayment: first,
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const offered = lines.includes(charge.planningCategory) ? lines : [...lines, charge.planningCategory].sort((a, b) => a.localeCompare(b));
  const set = (patch: Partial<ExpectedFormValues>) => {
    setValues((v) => ({ ...v, ...patch }));
    setError(null);
  };

  const save = async () => {
    if (savingRef.current) return;
    const checked = checkExpectedForm(values, today, first);
    if (typeof checked === "string") return setError(checked);
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await update(charge.id, checked);
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Change {charge.label}</DialogTitle>
          <DialogDescription>An expected charge shows under Recurring: Monthly and counts in what is still due until a charge from it comes in.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-semibold">Name</span>
            <Input aria-label="Name" value={values.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-semibold">Amount</span>
            <Input aria-label="Amount" inputMode="decimal" value={values.amount} onChange={(e) => set({ amount: e.target.value })} />
          </div>
          <LineAndAccount values={values} onChange={set} lines={offered} accounts={accounts} />
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-semibold">First payment</span>
            <Input aria-label="First payment" type="date" min={first < today ? first : today} value={values.firstPayment} onChange={(e) => set({ firstPayment: e.target.value })} />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} disabled={saving}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
