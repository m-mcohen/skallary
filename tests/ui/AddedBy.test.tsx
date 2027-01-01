// @vitest-environment jsdom
// tests/ui/AddedBy.test.tsx
// The line on each what-if and goal that says who added it and who last changed it.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  features: { partner: true, charityPot: true, holidays: true, yearlyBills: true, taxEstimate: false },
  load: vi.fn(),
}));
vi.mock("../../src/ui/lib/household-features-store", () => ({ useHouseholdFeatures: () => mocks.features }));
vi.mock("../../src/ui/lib/db-history", () => ({ getHistoryNamesUI: mocks.load }));

import { useHistoryNames } from "../../src/ui/AddedBy";
import GoalsSection, { type GoalsDataLayer } from "../../src/ui/GoalsSection";
import WhatIfSection, { type WhatIfDataLayer } from "../../src/ui/what-if/WhatIfSection";
import { DEFAULT_SALARY_ASSUMPTIONS } from "../../src/domain/salary";
import type { Goal } from "../../src/domain/plan-types";
import type { Scenario } from "../../src/domain/scenario";
import type { WhatIf } from "../../src/domain/what-if";
import type { Db } from "../../src/ui/lib/db";

const HOUSEHOLD = { youName: "Sam", partnerName: "Alex" };
const ADDED = { who: "me" as const, at: "2026-12-31T12:00:00" };
const both = { added: ADDED, changed: { who: "partner" as const, at: "2027-01-02T12:00:00" } };
const answer = (entry: object, household: object | null = HOUSEHOLD) => ({
  names: { "what-if:w1": entry, "goal:g1": entry, "goal:g2": entry },
  household,
});
const BEFORE = "Added by Sam, Dec 31, 2026.";
const AFTER = "Added by Sam, Dec 31, 2026. Last changed by Alex, Jan 2.";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-05T12:00:00"));
  mocks.features.partner = true;
  mocks.load.mockReset();
  mocks.load.mockResolvedValue(answer(both));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const goal = (over: Partial<Goal> = {}): Goal => ({
  id: "g1", name: "Boat", goalType: "savings", targetAmountCents: 100_000, targetDate: null, priority: 1,
  currentAmountCents: 0, plannedMonthlyCents: 0, notes: "", archivedAt: null, ongoingMonthlyCents: 0,
  ongoingStartedPeriod: null, ongoingBudgetLine: null, completedAt: null, ...over,
});

function goalsLayer(...start: Goal[]) {
  let goals = start;
  const put = (id: string, over: Partial<Goal>) => {
    goals = goals.map((g) => (g.id === id ? { ...g, ...over } : g));
  };
  const layer = {
    loadDb: async () => ({}) as Db,
    listGoals: async () => goals,
    upsertGoal: vi.fn(async (_db: Db, g: Goal) => put(g.id, g)),
    deleteGoal: vi.fn(async (_db: Db, id: string) => {
      goals = goals.filter((g) => g.id !== id);
    }),
    listWishlistItems: async () => [],
    getAccounts: async () => [],
    getAccountBalances: async () => [],
    getTransactions: async () => [],
    listGoalAccountLinks: async () => [],
    replaceGoalAccountLinks: vi.fn(async () => {}),
    setGoalState: vi.fn(async (_db: Db, id: string, change: { completed?: boolean }) =>
      put(id, change.completed === undefined ? {} : { completedAt: change.completed ? "2027-01-05T12:00:00" : null })),
    getBudgetLines: async () => [],
    getBudgetExtras: async () => ({ changes: [] }),
  } satisfies Partial<GoalsDataLayer>;
  return layer;
}

const row: Scenario = { id: "w1", planId: "p1", name: "Offer A", isDefault: false, income: { kind: "plan" }, expenseDeltas: [], createdAt: "" };
const whatIf: WhatIf = {
  scenarioId: "w1", salaryGrossAnnualCents: null, salaryFromPeriod: null, rows: [],
  changes: [{ id: "c1", position: 1, kind: "add", label: "New car", planningCategory: "Car payment", amountCents: 70_000, fromPeriod: "2027-03", untilPeriod: null, loan: null }],
};

function whatIfLayer() {
  const rows = new Map([[row.id, row]]);
  const ifs = new Map([[whatIf.scenarioId, whatIf]]);
  const layer = {
    loadDb: async () => ({}) as Db,
    listScenarios: async () => [...rows.values()],
    listWhatIfs: async () => [...ifs.values()],
    saveWhatIf: vi.fn(async (_db: Db, w: WhatIf) => {
      ifs.set(w.scenarioId, w);
    }),
    createWhatIf: vi.fn(async (_db: Db, planId: string, id: string, name: string) => {
      const w: WhatIf = { ...whatIf, scenarioId: id, changes: [] };
      rows.set(id, { ...row, id, planId, name });
      ifs.set(id, w);
      return w;
    }),
    upsertScenario: vi.fn(async (_db: Db, s: Scenario) => {
      rows.set(s.id, s);
    }),
    deleteScenario: vi.fn(async () => {}),
    getBudgetLines: async () => [],
    getSalarySettings: async () => DEFAULT_SALARY_ASSUMPTIONS,
    listGoals: async () => [],
    getAccounts: async () => [],
    getAccountBalances: async () => [],
    listGoalAccountLinks: async () => [],
    getTransactions: async () => [],
    getLifestyleGroups: async () => null,
  } satisfies WhatIfDataLayer;
  return layer;
}

const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("button", { name }));
const toggle = async () => fireEvent.click(await screen.findByRole("switch", { name: "Include New car" }));

const screens = [
  {
    what: "what-if",
    open: () => {
      const layer = whatIfLayer();
      render(<WhatIfSection planId="p1" dataLayer={layer} />);
      return { save: toggle, saved: layer.saveWhatIf };
    },
  },
  {
    what: "goal",
    open: () => {
      const layer = goalsLayer(goal());
      render(<GoalsSection dataLayer={layer} />);
      return { save: () => click("Mark Boat complete"), saved: layer.setGoalState };
    },
  },
];

describe.each(screens)("the names on a $what", ({ open }) => {
  test("show who added and who last changed it", async () => {
    open();
    const line = await screen.findByText(AFTER);
    expect(line.className).toContain("break-words");
  });

  test("change after a save, without reloading the page", async () => {
    mocks.load.mockResolvedValueOnce(answer({ added: ADDED, changed: null }));
    const { save } = open();
    await screen.findByText(BEFORE);
    await save();
    expect(await screen.findByText(AFTER)).toBeTruthy();
  });

  test.each([
    ["with no partner named", () => mocks.load.mockResolvedValue(answer(both, { youName: "Sam", partnerName: null }))],
    ["with Partner off", () => void (mocks.features.partner = false)],
    ["when the read fails", () => mocks.load.mockRejectedValue(new Error("down"))],
    ["when the read answers something else", () => mocks.load.mockResolvedValue({})],
  ])("are absent %s, and the screen still saves", async (_when, arrange) => {
    arrange();
    const { save, saved } = open();
    await save();
    await waitFor(() => expect(saved).toHaveBeenCalled());
    await waitFor(() => expect(mocks.load.mock.calls.length).toBeGreaterThan(1));
    expect(screen.queryByText(/Added by/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("are read again when the window is returned to", async () => {
    mocks.load.mockResolvedValueOnce(answer({ added: ADDED, changed: null }));
    open();
    await screen.findByText(BEFORE);
    fireEvent.focus(window);
    expect(await screen.findByText(AFTER)).toBeTruthy();
  });
});

describe("every save on Goals reads the names again", () => {
  const done = { completedAt: "2027-01-01T00:00:00.000Z" };
  const costly = { ongoingMonthlyCents: 20_000 };
  test.each<[string, Partial<Goal>, (string | RegExp)[]]>([
    ["an edit", {}, ["Edit Boat", "Save goal"]],
    ["a new goal", {}, ["Add goal", "Save goal"]],
    ["its accounts", {}, ["Accounts for Boat", "Save accounts"]],
    ["archiving", {}, ["Archive Boat", "Archive goal"]],
    ["unarchiving", { archivedAt: "2027-01-01T00:00:00.000Z" }, [/Show archived goals/, "Unarchive Boat"]],
    ["marking complete", {}, ["Mark Boat complete"]],
    ["unmarking", done, ["Unmark Boat complete", "Unmark complete"]],
    ["completing without starting the cost", costly, ["Mark Boat complete", "Not now"]],
    ["starting the cost", costly, ["Start this cost for Boat", "Add to budget"]],
  ])("%s", async (what, over, presses) => {
    render(<GoalsSection dataLayer={goalsLayer(goal(over))} planId="p1" />);
    await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(1));
    for (const [i, name] of presses.entries()) {
      await click(name);
      if (what === "a new goal" && i === 0) {
        fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Bike" } });
        fireEvent.change(screen.getByLabelText(/^Target amount/), { target: { value: "500" } });
      }
    }
    await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(2));
  });

  test("an archived goal shows the line on its card", async () => {
    render(<GoalsSection dataLayer={goalsLayer(goal({ archivedAt: "2027-01-01T00:00:00.000Z" }))} />);
    await click(/Show archived goals/);
    expect(await screen.findByText(AFTER)).toBeTruthy();
  });

  test("a failed save does not", async () => {
    const layer = goalsLayer(goal());
    layer.setGoalState.mockRejectedValue(new Error("no"));
    render(<GoalsSection dataLayer={layer} />);
    await click("Mark Boat complete");
    await screen.findByText("Couldn't load goals");
    expect(mocks.load).toHaveBeenCalledTimes(1);
  });
});

// jsdom has no layout and loads no stylesheet, so this cannot show that a long name fits a phone
// screen. It proves only what the picker itself asks for: it may shrink, it may not outgrow its row,
// and no class or inline style on it sets another width or minimum width.
test("the what-if picker asks for no width that would stop it shrinking", async () => {
  render(<WhatIfSection planId="p1" dataLayer={whatIfLayer()} />);
  const picker = await screen.findByRole("combobox", { name: "What-if" });
  const widths = [...picker.classList].filter((name) => /(^|:)!?(min-w|max-w|w|size)-/.test(name));
  expect(widths.sort()).toEqual(["max-w-full", "min-w-0"]);
  expect([picker.style.width, picker.style.minWidth, picker.style.maxWidth]).toEqual(["", "", ""]);
});

describe("every save on What if reads the names again", () => {
  test.each([
    ["a switch", async () => toggle()],
    ["a new what-if", async () => {
      await click("New what-if");
      fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Offer B" } });
      await click("Create");
    }],
    ["a rename", async () => {
      await click("Rename");
      fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Offer B" } });
      await click("Save name");
    }],
  ])("%s", async (_what, save) => {
    render(<WhatIfSection planId="p1" dataLayer={whatIfLayer()} />);
    await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(1));
    await save();
    await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(2));
  });

  test("a failed save does not", async () => {
    const layer = whatIfLayer();
    layer.saveWhatIf.mockRejectedValue(new Error("no"));
    render(<WhatIfSection planId="p1" dataLayer={layer} />);
    await toggle();
    await screen.findByRole("alert");
    expect(mocks.load).toHaveBeenCalledTimes(1);
  });

  test("a save does not wait for the names", async () => {
    const layer = whatIfLayer();
    render(<WhatIfSection planId="p1" dataLayer={layer} />);
    await screen.findByText(AFTER);
    mocks.load.mockReturnValue(new Promise(() => {}));
    await toggle();
    await waitFor(() => expect((screen.getByRole("button", { name: "Rename" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByRole("switch", { name: "Include New car" }).getAttribute("aria-checked")).toBe("false");
  });
});

describe("useHistoryNames", () => {
  test("a slower earlier answer never replaces a later one", async () => {
    const waiting: ((v: unknown) => void)[] = [];
    const load = vi.fn(() => new Promise((resolve) => waiting.push(resolve)));
    const { result } = renderHook(() => useHistoryNames(load as never));
    await act(async () => void result.current.reload());
    await act(async () => waiting[1](answer(both)));
    await act(async () => waiting[0](answer({ added: ADDED, changed: null })));
    expect(result.current.textFor("goal", "g1")).toBe(AFTER);
  });

  test("a failed read hides the line until the next good one", async () => {
    const { result } = renderHook(() => useHistoryNames());
    await waitFor(() => expect(result.current.textFor("what-if", "w1")).toBe(AFTER));
    mocks.load.mockRejectedValueOnce(new Error("down"));
    await act(() => result.current.reload());
    expect(result.current.textFor("what-if", "w1")).toBeNull();
    await act(() => result.current.reload());
    expect(result.current.textFor("what-if", "w1")).toBe(AFTER);
  });
});
