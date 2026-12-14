// src/ui/budget/HealthLedgerGroup.tsx -- the HSA's ledger on a medical line's panel: the balance,
// this year's deposits against the limit, and medical spending against what the HSA paid back.
// The figures come from the server's ledger (GET /api/pots/hsa/ledger) and the words from
// health-words.ts, which skl hsa show prints too; nothing is worked out here. The balance is never estimated from the deposits.
//
// Registries checked: searched @shadcn for "description list key value" style blocks; nothing
// beat the key and value list the charity pot's ledger (MaaserLedgerGroup in LinePanel.tsx)
// already draws, which this follows.
import { displayAccountName } from "../../domain/account-display";
import type { HealthLedger } from "../../domain/pots/health-pot";
import { healthLedgerWords } from "../../domain/pots/health-words";

export default function HealthLedgerGroup({ ledger, name, today }: { ledger: HealthLedger; name: string; today?: string }) {
  const l = ledger;
  const { over, noLimit, lines } = healthLedgerWords(l, today);
  return (
    <section role="group" aria-label={`${name} ledger`} data-testid="hsa-ledger" className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3 text-sm">
      <span className="font-medium">The {name} ledger{l.account ? `: ${displayAccountName(l.account.name)}` : ""}</span>
      {over && <p className="text-sm text-destructive">{over}</p>}
      {noLimit && <p className="text-xs text-muted-foreground">{noLimit}</p>}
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
