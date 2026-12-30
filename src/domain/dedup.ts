import type { NormalizedTxn } from "./types";
import { isSavingCategory, isInvestmentIncomeCategory } from "./savings";
import { healthKindOf } from "./pots/health-role";

// Income detection. Exact-match list plus any category containing "income"
// (e.g. Monarch's "Other Income", "Business Income") -- these previously fell
// through as EXPENSES and showed up as negative expense lines, deflating the
// budget. No expense category contains
// the word "income", so the substring is safe.
export function isIncomeCategory(name: string): boolean {
  const n = name.toLowerCase();
  return ["paychecks", "income", "interest", "bonus", "interest income"].includes(n) || n.includes("income");
}

// Money moving between the user's own accounts, by category name. Paying a card
// moves money from checking to the card; the purchases on the card are the
// spending, already counted in their own categories. The pair matcher catches
// most card payments; the ones it misses (a leg outside the tracked accounts, or
// more than 3 days apart) showed up as spending. The label
// stays, the spending does not. Exact name, any case, read on the PLANNING
// category, so the mappings table stays the owner of the taxonomy: mapping a
// feed category into this name makes it a transfer, and mapping this name to
// another makes it spending again (Settings, Mappings is the undo path).
export function isTransferCategory(name: string): boolean {
  return name.trim().toLowerCase() === "credit card payment";
}

// The order below IS the design. First match wins.
//
//   0. a row the HSA has given a role with a fixed reading reads as that role
//      (src/domain/pots/health-role.ts), ahead of every flag, category and
//      bucket below, under a name that agrees with the kind;
//   1. a wash counts nowhere;
//   2. a crossing into a savings destination is SAVING -- and it must beat the
//      transfer flag, because the pair matcher has already set that flag on
//      both legs of the very move we are trying to count;
//   3. a saving CATEGORY is saving, the escape hatch for legacy rows whose
//      second leg is not in the data;
//   4. transfers, as before;
//   5. investment income before ordinary income, since "Interest" would
//      otherwise be swallowed by the income test below it.
export function classify(txn: NormalizedTxn, mapping: Record<string, string>) {
  const raw = txn.sourceCategory ?? "Uncategorized";
  const planningCategory = mapping[raw] ?? raw;

  const healthKind = healthKindOf(txn.healthRole);
  if (healthKind) return { planningCategory: labelForFixedKind(healthKind, planningCategory, raw), kind: healthKind };
  if (txn.isWash) return { planningCategory, kind: "transfer" as const };
  // The user's explicit "this is a transfer" beats everything below it.
  if (txn.transferByCorrection) return { planningCategory, kind: "transfer" as const };
  if (txn.savingBucket) return { planningCategory: txn.savingBucket, kind: "saving" as const };
  if (isSavingCategory(planningCategory)) return { planningCategory, kind: "saving" as const };

  if (txn.isTransfer || isTransferCategory(planningCategory)) {
    return { planningCategory, kind: "transfer" as const };
  }
  if (isInvestmentIncomeCategory(planningCategory) || isInvestmentIncomeCategory(raw)) {
    return { planningCategory, kind: "investment_income" as const };
  }
  const isIncome = isIncomeCategory(planningCategory) || isIncomeCategory(raw);
  return { planningCategory, kind: isIncome ? ("income" as const) : ("expense" as const) };
}

/**
 * The name a role's figure is counted under, so it agrees with the kind the way every ordinary row's
 * does: many readers decide where a figure goes from its line name. `planningCategory` and `raw` are
 * the two values classify computes. A transfer keeps its name (it counts in no figure). Spending keeps
 * an ordinary spending name, else Uncategorized. Investment income keeps an investment income name,
 * its own category's if only that one is, else Interest. The row's own category is never rewritten.
 */
export function labelForFixedKind(kind: "transfer" | "expense" | "investment_income", planningCategory: string, raw: string): string {
  if (kind === "transfer") return planningCategory;
  if (kind === "expense") {
    const notSpending = isSavingCategory(planningCategory) || isTransferCategory(planningCategory)
      || isIncomeCategory(planningCategory) || isInvestmentIncomeCategory(planningCategory);
    return notSpending ? "Uncategorized" : planningCategory;
  }
  if (isInvestmentIncomeCategory(planningCategory)) return planningCategory;
  if (isInvestmentIncomeCategory(raw)) return raw;
  return "Interest";
}

/**
 * The line a prepared row belongs to, for a reader that needs the name and not the kind. A row with no
 * category has no line. A row with an HSA role of fixed reading gets the name the totals use;
 * every other row gets its mapped category, exactly as such readers worked it out before.
 */
export function lineNameOf(t: NormalizedTxn, mapping: Record<string, string>): string | null {
  if (!t.sourceCategory) return null;
  if (healthKindOf(t.healthRole) !== null) return classify(t, mapping).planningCategory;
  return mapping[t.sourceCategory] ?? t.sourceCategory;
}
