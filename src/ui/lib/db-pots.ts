// src/ui/lib/db-pots.ts -- one typed call per HSA route (server/api/potRoutes.ts). A refusal
// carries the server's own sentence, which the screens show as it is.
import type { HealthLedger, HealthMark, HealthPot, YearLimit } from "../../domain/pots/health-pot";

export interface HealthPotState {
  pot: HealthPot | null;
  accountId: string | null;
  accountProblem: string | null;
  earlierAccountIds: string[];
  limits: YearLimit[];
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { credentials: "same-origin", headers: { "Content-Type": "application/json" }, ...init });
  if (!res.ok) {
    let message = "That could not be done. Nothing was changed.";
    try {
      const body = (await res.json()) as { error?: unknown };
      if (typeof body.error === "string" && body.error) message = body.error;
    } catch {
      // The server sent no readable reason.
    }
    throw new Error(message);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const getHealthPotUI = () => call<HealthPotState>("/pots/hsa");
/** Settings, and with `accountId` the account in use, saved together or not at all. */
export const saveHealthPotUI = (pot: HealthPot & { accountId?: string | null }) => call<HealthPotState>("/pots/hsa", send("PUT", pot));
export const setHealthAccountUI = (accountId: string | null) => call<HealthPotState>("/pots/hsa/account", send("PUT", { accountId }));
export const forgetHealthAccountUI = (accountId: string) => call<HealthPotState>(`/pots/hsa/accounts/${encodeURIComponent(accountId)}`, send("DELETE"));
export const setHealthLimitUI = (year: number, limitCents: number) => call<HealthPotState>(`/pots/hsa/limits/${year}`, send("PUT", { limitCents }));
export const getHealthLedgerUI = (today?: string) => call<HealthLedger | null>(`/pots/hsa/ledger${today ? `?today=${encodeURIComponent(today)}` : ""}`);
export const getHealthMarksUI = () => call<HealthMark[]>("/pots/hsa/marks");
export const saveHealthMarkUI = (id: string) => call<void>(`/pots/hsa/marks/${encodeURIComponent(id)}`, send("PUT", { kind: "not_hsa" }));
export const deleteHealthMarkUI = (id: string) => call<void>(`/pots/hsa/marks/${encodeURIComponent(id)}`, send("DELETE"));
