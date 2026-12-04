import { readFileSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { dataFolder } from "../../src/data/data-folder.node.js";
import { claimSetupToken, runSimpleFinSync } from "../services/simplefinService.js";
import { autoSyncDue } from "../../src/domain/simplefin.js";
import type { BankFeed } from "./bankFeed.js";

/**
 * Where the one-time setup token is read from.
 *
 * A file rather than a request body or an environment variable: the token
 * decodes to credentials for every linked bank, so it stays on disk beside the
 * database in the app's data folder and never travels through a chat, a commit,
 * or a shell history.
 */
export function setupTokenPath(): string {
  return join(dataFolder(), "simplefin-token.txt");
}

export const simplefinFeed: BankFeed = {
  id: "simplefin",
  name: "SimpleFIN Bridge",
  state(repo) {
    const state = repo.getSimpleFinState();
    return {
      linked: !!state?.accessUrl,
      lastSyncedAt: state?.lastSyncedAt ?? null,
      earliestBackfilled: state?.earliestBackfilled ?? null,
      lastErrors: state?.lastErrors ?? [],
      accessLost: !!state?.accessUrl && (state.lastErrors ?? []).some((e) => e.code === "gen.auth"),
    };
  },
  async link(repo, deps) {
    const existing = repo.getSimpleFinState();
    if (existing?.accessUrl) return { alreadyLinked: true };

    const path = setupTokenPath();
    if (!existsSync(path)) {
      throw new Error(
        `No setup token found. Generate one on the SimpleFIN Bridge and save it to ${path} (the token is credentials for every linked bank, so it stays on disk rather than being pasted anywhere).`
      );
    }
    const token = readFileSync(path, "utf8").trim();
    if (!token) throw new Error(`${path} is empty -- paste the setup token from the SimpleFIN Bridge into it.`);

    const accessUrl = await claimSetupToken(token, deps.fetchFn);
    repo.setSimpleFinState({ accessUrl, lastSyncedAt: null, earliestBackfilled: null, lastErrors: [] });
    return { alreadyLinked: false };
  },
  async relink(repo, deps) {
    const state = repo.getSimpleFinState();
    if (!state?.accessUrl) throw new Error("SimpleFIN is not connected yet. Use Connect.");
    if (!simplefinFeed.state(repo).accessLost) throw new Error("SimpleFIN access still works, so there is nothing to reconnect. Use Sync now.");

    const path = setupTokenPath();
    if (!existsSync(path)) {
      throw new Error(
        `No setup token found. Generate a new one on the SimpleFIN Bridge and save it to ${path}, then press Reconnect. Your data is kept.`
      );
    }
    const token = readFileSync(path, "utf8").trim();
    if (!token) throw new Error(`${path} is empty -- paste the new setup token from the SimpleFIN Bridge into it.`);

    const accessUrl = await claimSetupToken(token, deps.fetchFn);
    repo.setSimpleFinState({ accessUrl, lastSyncedAt: state.lastSyncedAt, earliestBackfilled: state.earliestBackfilled, lastErrors: [] });
  },
  unlink(repo) {
    repo.inTransaction(() => {
      if (!repo.getSimpleFinState()?.accessUrl) return;
      repo.setSimpleFinState({ accessUrl: null, lastSyncedAt: null, earliestBackfilled: null, lastErrors: [] });
      try {
        unlinkSync(setupTokenPath());
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          throw new Error("Skallary couldn't delete the token file. Check that you can delete it, then try again.");
        }
      }
    });
  },
  sync: runSimpleFinSync,
  autoSyncDue(repo, nowMs) {
    const state = repo.getSimpleFinState();
    return autoSyncDue({ accessUrl: state?.accessUrl ?? null, lastSyncedAt: state?.lastSyncedAt ?? null }, nowMs);
  },
  resetBackfill(repo, days, nowMs) {
    const state = repo.getSimpleFinState();
    if (!state?.accessUrl) throw new Error("Not connected to SimpleFIN.");
    // `days` bounds how far back the next sync walks. The Bridge disables the
    // token past ~24 calls a day, and it only holds 90 days of history anyway,
    // so re-fetching the whole reachable span burns the budget to request
    // windows that are certain to come back empty.
    const earliestBackfilled = days
      ? new Date(nowMs - days * 86_400_000).toISOString().slice(0, 10)
      : null;
    repo.setSimpleFinState({ ...state, lastSyncedAt: null, earliestBackfilled });
  },
};
