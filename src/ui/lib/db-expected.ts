// src/ui/lib/db-expected.ts -- one typed call per expected-charge route (server/api/expectedChargesRoutes.ts).
// A refusal carries the server's own sentence, which the screens show as it is.
import type { ExpectedCharge } from "../../domain/expected-charges";
import { call, send } from "./db-yearly";

export interface ExpectedChargeInput {
  label: string;
  amountCents: number;
  planningCategory: string;
  accountId: string | null;
  /** YYYY-MM-DD, today or later. */
  firstPayment: string;
}

export const listExpectedChargesUI = () => call<ExpectedCharge[]>("/expected-charges");
export const addExpectedChargeUI = (input: ExpectedChargeInput) => call<ExpectedCharge>("/expected-charges", send("POST", input));
export const updateExpectedChargeUI = (id: number, input: ExpectedChargeInput) => call<ExpectedCharge>(`/expected-charges/${id}`, send("PUT", input));
export const removeExpectedChargeUI = (id: number) => call<void>(`/expected-charges/${id}`, send("DELETE"));
