// tests/domain/dashboard-layout.test.ts -- which Dashboard cards show, and in what order.
import { expect, test } from "vitest";
import {
  STANDARD_DASHBOARD_LAYOUT, cleanDashboardLayout, dashboardLayoutFromSetting, findCard, findSection,
  addDashboardEdit, applyDashboardEdits, cardMoveEdit, hideCard, moveCard, moveSection, resolveDashboard, sectionMoveEdit, showCard,
  visibilityEdit, type DashboardLayout,
} from "../../src/domain/dashboard-layout";

test("the standard layout is today's order with nothing hidden", () => {
  const r = resolveDashboard(STANDARD_DASHBOARD_LAYOUT, []);
  expect(r.map((s) => s.id)).toEqual(["chart", "spending-income", "period-comparison", "waiting", "yearly", "tiles", "recurring", "goals", "budget"]);
  expect(r.every((s) => s.shown && s.cards.every((c) => !c.hidden))).toBe(true);
});

test("sections move as wholes and cards move inside their section", () => {
  const l = moveCard(moveSection(STANDARD_DASHBOARD_LAYOUT, "goals", 0) as DashboardLayout, "tiles", "trailing", 0) as DashboardLayout;
  const r = resolveDashboard(l, []);
  expect(r[0].id).toBe("goals");
  expect(r.find((s) => s.id === "tiles")!.cards.map((c) => c.id)).toEqual(["trailing", "drawable", "burn", "held-back"]);
});

test("a card does not move to another section", () => {
  expect(moveCard(STANDARD_DASHBOARD_LAYOUT, "tiles", "income", 0)).toBe('"Income" is not in Figures.');
});

test("a section with every card hidden takes no space", () => {
  const l = hideCard(hideCard(STANDARD_DASHBOARD_LAYOUT, "fixed-costs") as DashboardLayout, "variable-costs") as DashboardLayout;
  expect(resolveDashboard(l, []).find((s) => s.id === "budget")!.shown).toBe(false);
});

test("a disabled Goals extra cannot be shown anyway", () => {
  let l = STANDARD_DASHBOARD_LAYOUT;
  const goals = () => resolveDashboard(l, ["goals"]).find((s) => s.id === "goals")!.cards[0];
  expect(goals()).toMatchObject({ hidden: true, hiddenWithPage: "Goals" });
  l = showCard(l, "goals", ["goals"]) as DashboardLayout;
  expect(typeof l).toBe("string");
});

test("saved overrides cannot reveal disabled Goals or Yearly bills and restoration keeps preferences", () => {
  const layout = L({ shownAnyway: ["goals", "yearly"] });
  const cards = resolveDashboard(layout, ["goals", "yearly"]).flatMap((s) => s.cards);
  expect(cards.filter((c) => c.id === "goals" || c.id === "yearly").map((c) => c.hidden)).toEqual([true, true]);
  expect(resolveDashboard(layout, []).filter((s) => s.id === "goals" || s.id === "yearly").map((s) => s.shown)).toEqual([true, true]);
  expect(typeof showCard(layout, "yearly", ["yearly"])).toBe("string");
});

test("stored junk reads as the standard layout, and unknown names are dropped", () => {
  expect(dashboardLayoutFromSetting("[")).toEqual(STANDARD_DASHBOARD_LAYOUT);
  expect(dashboardLayoutFromSetting(null)).toEqual(STANDARD_DASHBOARD_LAYOUT);
  expect(dashboardLayoutFromSetting(JSON.stringify({ hidden: ["gone"], sections: ["gone", "goals"], cards: { tiles: ["burn", "gone", "income"] } })))
    .toEqual({ hidden: [], shownAnyway: [], sections: ["goals"], cards: { tiles: ["burn"] } });
});

test("a card a later version adds, and one the saved order leaves out, shows in its standard place", () => {
  const r = resolveDashboard({ hidden: [], shownAnyway: [], sections: ["goals"], cards: { tiles: ["burn"] } }, []);
  expect(r.map((s) => s.id)).toEqual(["goals", "chart", "spending-income", "period-comparison", "waiting", "yearly", "tiles", "recurring", "budget"]);
  expect(r.find((s) => s.id === "tiles")!.cards.map((c) => c.id)).toEqual(["burn", "drawable", "held-back", "trailing"]);
});

test("a save is checked and refused in plain words", () => {
  expect(cleanDashboardLayout({ hidden: ["nope"] })).toBe('There is no Dashboard card called "nope".');
  expect(cleanDashboardLayout({ hidden: [], sections: ["nope"] })).toBe('There is no Dashboard section called "nope".');
  expect(cleanDashboardLayout({ hidden: [], cards: { tiles: ["income"] } })).toBe('"Income" is not in Figures.');
  expect(cleanDashboardLayout({ hidden: ["burn", "burn"] })).toBe("Monthly budget is listed twice.");
  expect(cleanDashboardLayout("x")).toBe("The Dashboard layout is not in a form that can be saved.");
  expect(cleanDashboardLayout({ hidden: ["burn"], shownAnyway: [], sections: ["goals"], cards: { tiles: ["burn"] } }))
    .toEqual({ hidden: ["burn"], shownAnyway: [], sections: ["goals"], cards: { tiles: ["burn"] } });
});

test("hiding a card takes it off the shown-anyway list, and words find cards and sections", () => {
  const shown = { ...STANDARD_DASHBOARD_LAYOUT, shownAnyway: ["goals"] };
  expect((hideCard(shown, "goals") as DashboardLayout).shownAnyway).toEqual([]);
  expect(findCard(" monthly BUDGET ")?.id).toBe("burn");
  expect(findSection("budget figures")?.id).toBe("budget");
  expect(findCard("nothing")).toBeNull();
});

// Edits from Customize, laid on the layout saved when Done is pressed (another window may have saved since).
const L = (over: Partial<DashboardLayout> = {}): DashboardLayout => ({ hidden: [], shownAnyway: [], sections: [], cards: {}, ...over });
const ok = (r: DashboardLayout | string) => r as DashboardLayout;
const order = (l: DashboardLayout) => resolveDashboard(l, []).map((s) => s.id);
const tiles = (l: DashboardLayout) => resolveDashboard(l, []).find((s) => s.id === "tiles")!.cards.map((c) => c.id);

test("a hide in each window: both are kept", () => {
  const latest = L({ hidden: ["goals"] }); // the other window hid Goals
  expect([...ok(applyDashboardEdits(latest, [visibilityEdit("burn", false, [])])).hidden].sort()).toEqual(["burn", "goals"]);
});

test("showing a card so the draft matches the standard layout does not undo another window's hide", () => {
  // This window opened with only Goals hidden and switched it on; the other window hid Monthly budget.
  const start = L({ hidden: ["goals"] });
  const edits = addDashboardEdit(start, [], visibilityEdit("goals", true, []));
  expect(ok(applyDashboardEdits(L({ hidden: ["goals", "burn"] }), edits)).hidden).toEqual(["burn"]);
});

test("a section move keeps a different section another window moved", () => {
  const edits = addDashboardEdit(L(), [], sectionMoveEdit(L(), "goals", 8)!); // Goals down, past Budget figures
  const latest = ok(moveSection(L(), "recurring", 0)); // the other window put Recurring first
  expect(order(ok(applyDashboardEdits(latest, edits)))).toEqual(["recurring", "chart", "spending-income", "period-comparison", "waiting", "yearly", "tiles", "budget", "goals"]);
});

test("card moves in the same section from two windows are both kept", () => {
  const edits = addDashboardEdit(L(), [], cardMoveEdit(L(), "tiles", "held-back", 1)!); // Held back up, past Monthly budget
  const latest = ok(moveCard(L(), "tiles", "trailing", 0)); // the other window put the 12-month average first
  expect(tiles(ok(applyDashboardEdits(latest, edits)))).toEqual(["trailing", "drawable", "held-back", "burn"]);
});

test("card moves in different sections from two windows are both kept", () => {
  const edits = addDashboardEdit(L(), [], cardMoveEdit(L(), "tiles", "held-back", 1)!);
  const latest = ok(moveCard(L(), "spending-income", "income", 0));
  const after = ok(applyDashboardEdits(latest, edits));
  expect(after.cards["spending-income"]).toEqual(["income", "this-month"]);
  expect(tiles(after)).toEqual(["drawable", "held-back", "burn", "trailing"]);
});

test("a card switched off stays off when another window hides its page", () => {
  const edits = addDashboardEdit(L(), [], visibilityEdit("goals", false, []));
  const after = ok(applyDashboardEdits(L(), edits));
  expect(after.hidden).toEqual(["goals"]);
  // The page is shown again later: the card the person switched off stays off.
  expect(resolveDashboard(after, []).find((s) => s.id === "goals")!.cards[0].hidden).toBe(true);
});

test("switching a card back, or moving an item back, leaves nothing to save; Reset is the only reset", () => {
  let edits = addDashboardEdit(L(), [], visibilityEdit("burn", false, []));
  edits = addDashboardEdit(L(), edits, visibilityEdit("burn", true, []));
  expect(edits).toEqual([]);
  edits = addDashboardEdit(L(), edits, sectionMoveEdit(L(), "goals", 0)!);
  const moved = ok(applyDashboardEdits(L(), edits));
  edits = addDashboardEdit(L(), edits, sectionMoveEdit(moved, "goals", 7)!);
  expect(edits).toEqual([]);
  edits = addDashboardEdit(L(), edits, { kind: "reset" });
  expect(applyDashboardEdits(L({ hidden: ["burn"], sections: ["goals"] }), edits)).toEqual(STANDARD_DASHBOARD_LAYOUT);
});

test("a card switched on while its page is hidden is shown anyway", () => {
  const edits = addDashboardEdit(L({ hidden: [] }), [], visibilityEdit("goals", true, ["goals"]));
  expect(ok(applyDashboardEdits(L(), edits)).shownAnyway).toEqual(["goals"]);
});

test("a final switch uses the layout received while Customize was open", () => {
  let edits = addDashboardEdit(L(), [], visibilityEdit("burn", false, []));
  const received = L({ hidden: ["burn", "goals"] });
  edits = addDashboardEdit(received, edits, visibilityEdit("burn", true, []));
  expect(edits).toEqual([{ kind: "show", card: "burn", anyway: false }]);
  expect(ok(applyDashboardEdits(received, edits)).hidden).toEqual(["goals"]);
});
