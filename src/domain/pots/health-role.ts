// src/domain/pots/health-role.ts -- what a row can be to the HSA, and the one reading of each role.
//
// This file imports nothing, so src/domain/dedup.ts can read it while src/domain/pots/health-pot.ts
// (which decides each row's role) imports dedup.ts, with no cycle.

/** What a row is to the HSA. Decided only in src/domain/pots/health-pot.ts. */
export type HealthRole =
  | "deposit" | "depositLeg" | "payback" | "paybackLeg" | "internal" | "washed" | "paidStraight" | "earnings" | "medical";

/**
 * The one reading of each role. Money moving, or a pair that cancels, is a transfer and counts in no
 * figure. Paid straight from the HSA is spending, whatever category or saving bucket the row carries.
 * Interest and dividends earned inside the HSA are investment income, never a deposit and never
 * Saving. Medical spending and no role have no fixed reading: the ordinary rules decide.
 */
export function healthKindOf(role: HealthRole | undefined | null): "transfer" | "expense" | "investment_income" | null {
  switch (role) {
    case "deposit": case "depositLeg": case "payback": case "paybackLeg": case "internal": case "washed":
      return "transfer";
    case "paidStraight":
      return "expense";
    case "earnings":
      return "investment_income";
    default:
      return null;
  }
}

export function isHealthTransferRole(role: HealthRole | undefined | null): boolean {
  return healthKindOf(role) === "transfer";
}

/**
 * For the places that decide what a row is from its flags without classify: whether the row counts
 * in no figure. With a role that has a fixed reading, that reading decides; otherwise the three
 * flags exactly as those places test them. With no role on a row it is the same test they ran before.
 */
export function rowCountsNowhere(t: { isTransfer?: boolean; isWash?: boolean; savingBucket?: string | null; healthRole?: HealthRole }): boolean {
  const kind = healthKindOf(t.healthRole);
  if (kind !== null) return kind === "transfer";
  return Boolean(t.isTransfer || t.isWash || t.savingBucket);
}
