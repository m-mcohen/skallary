// tests/domain/dashboard-layout.test.ts -- which Dashboard cards show, and in what order.
import { expect, test } from "vitest";
import {
  STANDARD_DASHBOARD_LAYOUT, cleanDashboardLayout, dashboardLayoutFromSetting, findCard, findSection,
  hideCard, moveCard, moveSection, resolveDashboard, showCard, type DashboardLayout,
} from "../../src/domain/dashboard-layout";

test("the standard layout is today's order with nothing hidden", () => {
  const r = resolveDashboard(STANDARD_DASHBOARD_LAYOUT, []);
  expect(r.map((s) => s.id)).toEqual(["chart", "spending-income", "waiting", "yearly", "tiles", "recurring", "goals", "budget"]);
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

test("a card is hidden with its page, says which, and can be shown anyway", () => {
  let l = STANDARD_DASHBOARD_LAYOUT;
  const goals = () => resolveDashboard(l, ["goals"]).find((s) => s.id === "goals")!.cards[0];
  expect(goals()).toMatchObject({ hidden: true, hiddenWithPage: "Goals" });
  l = showCard(l, "goals", ["goals"]) as DashboardLayout;
  expect(goals()).toMatchObject({ hidden: false, hiddenWithPage: null });
});

test("stored junk reads as the standard layout, and unknown names are dropped", () => {
  expect(dashboardLayoutFromSetting("[")).toEqual(STANDARD_DASHBOARD_LAYOUT);
  expect(dashboardLayoutFromSetting(null)).toEqual(STANDARD_DASHBOARD_LAYOUT);
  expect(dashboardLayoutFromSetting(JSON.stringify({ hidden: ["gone"], sections: ["gone", "goals"], cards: { tiles: ["burn", "gone", "income"] } })))
    .toEqual({ hidden: [], shownAnyway: [], sections: ["goals"], cards: { tiles: ["burn"] } });
});

test("a card a later version adds, and one the saved order leaves out, shows in its standard place", () => {
  const r = resolveDashboard({ hidden: [], shownAnyway: [], sections: ["goals"], cards: { tiles: ["burn"] } }, []);
  expect(r.map((s) => s.id)).toEqual(["goals", "chart", "spending-income", "waiting", "yearly", "tiles", "recurring", "budget"]);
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
  const shown = showCard(STANDARD_DASHBOARD_LAYOUT, "goals", ["goals"]) as DashboardLayout;
  expect((hideCard(shown, "goals") as DashboardLayout).shownAnyway).toEqual([]);
  expect(findCard(" monthly BUDGET ")?.id).toBe("burn");
  expect(findSection("budget figures")?.id).toBe("budget");
  expect(findCard("nothing")).toBeNull();
});
