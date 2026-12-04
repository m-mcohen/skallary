// src/domain/pot-presets.ts -- the starting points offered for the charity pot. A preset only
// fills in boxes a person can type (what the pot is, and the percent); it saves nothing and
// stores nothing of its own. No zakat preset: zakat is worked out on wealth, not on pay.
import type { PotKind } from "./charity-pot";

export interface GivingPreset {
  id: "tenth" | "own-percent" | "monthly" | "yearly";
  label: string;
  kind: PotKind;
  /** The percent box's new text; null leaves the box as it is. */
  percentText: string | null;
}

export const GIVING_PRESETS: readonly GivingPreset[] = [
  { id: "tenth", label: "A tenth of pay", kind: "percent", percentText: "10" },
  { id: "own-percent", label: "My own percent", kind: "percent", percentText: "" },
  { id: "monthly", label: "A set amount a month", kind: "monthly", percentText: null },
  { id: "yearly", label: "A set amount a year", kind: "yearly", percentText: null },
];

/** Names offered under the name box. The person can still type any name. */
export const POT_NAME_SUGGESTIONS = ["Charity", "Giving", "Tithe", "Maaser"] as const;
