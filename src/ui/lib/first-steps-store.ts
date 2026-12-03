// src/ui/lib/first-steps-store.ts
//
// The first steps checklist as the Dashboard card and Settings, Guide both read it. Built by
// createLayoutStore (src/ui/lib/layout-store.ts), the shared helper for a saved household choice, so a
// window that regains focus reads it again and an older answer cannot replace a newer choice.
// What is saved is the household's own choice (switched on, hidden); the steps and their ticks are
// worked out on the server from the app's real state and come back with every read and save.
import type { FirstStepsView } from "../../domain/first-steps";
import { getFirstStepsUI, setFirstStepsUI } from "./db-layout";
import { createLayoutStore } from "./layout-store";

/** Before the first read, and when the read fails: nothing to show. */
const NOTHING: FirstStepsView = { show: false, enabled: false, dismissed: false, steps: [], doneCount: 0 };

const store = createLayoutStore<FirstStepsView>({
  standard: NOTHING,
  read: getFirstStepsUI,
  write: (next) => setFirstStepsUI({ enabled: next.enabled, dismissed: next.dismissed }),
});

export const useFirstSteps = store.use;
export const refreshFirstSteps = store.refresh;
/** Save a change given as a function of the saved view, so it builds on what is saved now. */
export const saveFirstSteps = store.save;
/** Tests: forget the read value so each test starts clean. */
export const configureFirstStepsStore = store.reset;
