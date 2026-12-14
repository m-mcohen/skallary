// src/ui/budget/HealthLedgerGroup.tsx -- the HSA's ledger on a medical line's panel: the balance,
// this year's deposits against the limit, and medical spending against what the HSA paid back.
// The figures come from the server's ledger (GET /api/pots/hsa/ledger); nothing is worked out here
// but the words. The balance is never estimated from the deposits.
//
// Registries checked: searched @shadcn for "description list key value" style blocks; nothing
// beat the key and value list the charity pot's ledger (MaaserLedgerGroup in LinePanel.tsx)
// already draws, which this follows.
import { formatCents } from "../../domain/money";
import { formatPeriodLabel, formatShortDate } from "../../domain/period";
import { displayAccountName } from "../../domain/account-display";
import type { HealthLedger } from "../../domain/pots/health-pot";

export default function HealthLedgerGroup({ ledger, name, today }: { ledger: HealthLedger; name: string; today?: string }) {
  const l = ledger;
  const balance = l.account === null
    ? "Choose the HSA's account in Settings to see its balance."
    : l.balanceCents === null
      ? "No balance from the bank yet."
      : `${formatCents(l.balanceCents)}${l.balanceDate ? ` as of ${formatShortDate(l.balanceDate, today)}` : ""}`;
  const lines: [string, string][] = [["In the HSA now", balance], ["Put in this year", formatCents(l.depositsCents)]];
  if (l.limitCents !== null) {
    lines.push([`Your limit for ${l.year}`, formatCents(l.limitCents)]);
    if (l.overCents !== null && l.overCents > 0) lines.push(["Over your limit", formatCents(l.overCents)]);
    else lines.push(["Room left", formatCents(l.roomCents ?? 0)]);
  }
  lines.push(
    [`Medical spending since ${formatPeriodLabel(l.since.slice(0, 7))}`, formatCents(l.medicalCents)],
    ["Paid back to you", formatCents(l.paidBackCents)],
    l.notYetPaidBackCents < 0 ? ["Paid back ahead", formatCents(-l.notYetPaidBackCents)] : ["Not yet paid back", formatCents(l.notYetPaidBackCents)],
    ["Paid straight from the HSA", formatCents(l.paidStraightCents)],
  );
  return (
    <section role="group" aria-label={`${name} ledger`} data-testid="hsa-ledger" className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3 text-sm">
      <span className="font-medium">The {name} ledger{l.account ? `: ${displayAccountName(l.account.name)}` : ""}</span>
      {l.limitCents !== null && l.overCents !== null && l.overCents > 0 && (
        <p className="text-sm text-destructive">{`Deposits this year are ${formatCents(l.overCents)} over your limit of ${formatCents(l.limitCents)}.`}</p>
      )}
      {l.limitCents === null && <p className="text-xs text-muted-foreground">Type your limit for {l.year} to see how much room is left.</p>}
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
        {lines.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="tabular-nums sm:text-right">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
