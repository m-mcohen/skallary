// The changes the history knows, one row per route, and the sentence each one leaves. A route that is not
// here counts as a change that was missed (server/history/recorder.ts). The rows are in actions/, by kind.
import { accountRows } from "./actions/account.js";
import { budgetRows } from "./actions/budget.js";
import { NOT_RECORDED, type Action, type ActionTable } from "./actions/common.js";
import { planningRows } from "./actions/planning.js";
import { recurringRows } from "./actions/recurring.js";
import { settingRows } from "./actions/setting.js";
import { transactionRows } from "./actions/transaction.js";

export { bankSyncLine } from "./actions/account.js";
export { NOT_RECORDED, type Action, type ActionContext } from "./actions/common.js";

/** The person's own view of the app, not the household's records. */
const notRecorded = [
  "POST /first-steps/begin", "POST /first-steps/layout-opened", "POST /open-window",
  "POST /settings/backups/open-folder", "POST /settings/guide", "POST /settings/theme",
  "POST /setup/open-token-folder", "PUT /settings/first-steps", "PUT /settings/setup-progress/:step",
];

export const ACTIONS: ActionTable = {
  ...budgetRows,
  ...transactionRows,
  ...planningRows,
  ...recurringRows,
  ...accountRows,
  ...settingRows,
  ...Object.fromEntries(notRecorded.map((key) => [key, NOT_RECORDED])),
};

const decoded = (value: string) => {
  try { return decodeURIComponent(value); } catch { return value; }
};

/** The row for a request, matched as Express matches routes: any capitals, one trailing slash. */
export function findAction(method: string, path: string): { key: string; action: Action | typeof NOT_RECORDED; params: Record<string, string> } | null {
  const actual = path.replace(/\/$/, "").split("/");
  for (const [key, action] of Object.entries(ACTIONS)) {
    const [verb, pattern] = key.split(" ");
    const segments = pattern.split("/");
    if (verb !== method || segments.length !== actual.length) continue;
    const params: Record<string, string> = {};
    const matches = segments.every((segment, i) => {
      if (!segment.startsWith(":")) return segment.toLowerCase() === actual[i].toLowerCase();
      if (!actual[i]) return false;
      params[segment.slice(1)] = decoded(actual[i]);
      return true;
    });
    if (matches) return { key, action, params };
  }
  return null;
}
