// server/services/expectedChargesService.ts -- monthly charges the household expects but has not paid yet
// ("Add a recurring charge", "Not in my spending yet", Every month). The checks the screen makes are made again
// here, in the same words: a name, an amount above zero, one of the budget's spending lines (not Charity), an
// account the app knows or none, and a first payment today or later.
import { sideOf } from "../../src/domain/budget-income.js";
import { firstPaymentOf, validateExpectedCharge, type ExpectedChargeFields } from "../../src/domain/expected-charges.js";
import { localDateIso } from "../../src/domain/period.js";
import { MAASER_CATEGORY } from "../../src/domain/scenario.js";
import { expectedChargesStore } from "../../src/data/expected-charges.store.js";
import { openRepo } from "../db/openDb.js";
import { getAccounts } from "./readService.js";

export function expectedChargesService(now = () => new Date()) {
  const repo = openRepo();
  const store = expectedChargesStore(repo.connection(), now);
  const today = () => localDateIso(now());
  // The lines the Budget screen shows, as the yearly bill form checks them.
  const knownLines = () => new Set(repo.listPlans().flatMap(plan =>
    [...repo.getBudgetLines(plan.id), ...repo.listBudgetChanges(plan.id)].map(row => row.planningCategory)));

  function checked(input: unknown, keepFirstPayment: string | null): ExpectedChargeFields {
    const clean = validateExpectedCharge(input);
    if (typeof clean === "string") throw new Error(clean);
    if (!knownLines().has(clean.planningCategory)) throw new Error("That budget line is not in your budget. Pick one of your budget lines for this charge.");
    if (sideOf(clean.planningCategory) !== "spending" || clean.planningCategory === MAASER_CATEGORY) throw new Error("An expected charge goes on a spending line other than Charity.");
    if (clean.accountId && !getAccounts().some(a => a.id === clean.accountId)) throw new Error("That account could not be found. Pick another, or leave Paid from empty.");
    const first = firstPaymentOf(clean);
    if (first < today() && first !== keepFirstPayment) throw new Error("The first payment is in the past. Pick today or a later date.");
    return clean;
  }

  function active(id: number) {
    const charge = store.get(id);
    if (!charge || charge.archivedAt) throw new Error("That expected charge no longer exists.");
    return charge;
  }

  return {
    list: () => store.list(),
    add(input: unknown) {
      const clean = checked(input, null);
      return store.transaction(() => store.add(clean));
    },
    update(id: number, input: unknown) {
      return store.transaction(() => {
        const charge = active(id);
        // An edit may keep a first payment that has since passed; a new date must be today or later.
        return store.update(id, checked(input, firstPaymentOf(charge)));
      });
    },
    remove(id: number) {
      store.transaction(() => {
        active(id);
        store.archive(id);
      });
    },
  };
}
