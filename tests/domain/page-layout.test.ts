// tests/domain/page-layout.test.ts -- which pages show, and in what order.
import { expect, test } from "vitest";
import { PAGES } from "../../src/domain/pages";
import {
  STANDARD_PAGE_LAYOUT, applyPageLayout, cleanPageLayout, findPage, hidePage, movePage, pageLayoutFromSetting, pageMoveFrom, placePage, switchedOffNote,
} from "../../src/domain/page-layout";

test("the standard layout shows every page in today's order", () => {
  const { all, shown } = applyPageLayout(PAGES, STANDARD_PAGE_LAYOUT);
  expect(all.map((p) => p.id)).toEqual(PAGES.map((p) => p.id));
  expect(shown).toEqual(all);
});
test("a hidden page leaves shown but stays in all", () => {
  const { all, shown } = applyPageLayout(PAGES, { hidden: ["goals"], order: {} });
  expect(shown.some((p) => p.id === "goals")).toBe(false);
  expect(all.some((p) => p.id === "goals")).toBe(true);
});
test("pages reorder inside their group and Dashboard stays first", () => {
  const { all } = applyPageLayout(PAGES, { hidden: [], order: { record: ["reports", "transactions", "accounts"] } });
  expect(all.filter((p) => p.group === "record").map((p) => p.id)).toEqual(["dashboard", "reports", "transactions", "accounts"]);
});
test("a page the saved order does not name lands at the end of its group, shown", () => {
  const { shown } = applyPageLayout(PAGES, { hidden: [], order: { plan: ["goals"] } });
  expect(shown.filter((p) => p.group === "plan").map((p) => p.id)).toEqual(["goals", "budget", "recurring"]);
});
test("Settings and Help stay last in the unlabeled group", () => {
  const { all } = applyPageLayout(PAGES, { hidden: [], order: { other: ["notes"] } });
  expect(all.filter((p) => p.group === "other").map((p) => p.id)).toEqual(["notes", "settings", "help"]);
});
test("stored junk reads as the standard layout", () => {
  expect(pageLayoutFromSetting("{not json")).toEqual(STANDARD_PAGE_LAYOUT);
  expect(pageLayoutFromSetting(null)).toEqual(STANDARD_PAGE_LAYOUT);
  expect(pageLayoutFromSetting(JSON.stringify({ hidden: ["nope", "settings", "goals", "goals"], order: { plan: ["whatif", "goals"] } })))
    .toEqual({ hidden: ["goals"], order: { plan: ["goals"] } });
});
test("a save refuses what a person must not do, in plain words", () => {
  expect(hidePage(STANDARD_PAGE_LAYOUT, "dashboard")).toBe("The Dashboard cannot be hidden.");
  expect(hidePage(STANDARD_PAGE_LAYOUT, "settings")).toBe("Settings cannot be hidden.");
  expect(hidePage(STANDARD_PAGE_LAYOUT, "help")).toBe("Help cannot be hidden.");
  expect(cleanPageLayout({ hidden: ["nope"], order: {} })).toBe('There is no page called "nope".');
  expect(movePage(STANDARD_PAGE_LAYOUT, "dashboard", 2)).toBe("The Dashboard stays first.");
  expect(movePage(STANDARD_PAGE_LAYOUT, "settings", 0)).toBe("Settings and Help stay where they are.");
});
test("movePage moves inside the group", () => {
  const l = movePage(STANDARD_PAGE_LAYOUT, "reports", 0);
  expect(typeof l).toBe("object");
  const { all } = applyPageLayout(PAGES, l as never);
  expect(all.filter((p) => p.group === "record").map((p) => p.id)).toEqual(["dashboard", "reports", "accounts", "transactions"]);
});
test("findPage reads a label or an id", () => {
  expect(findPage(" what if ")?.id).toBe("whatif");
  expect(findPage("Goals")?.id).toBe("goals");
  expect(findPage("nothing")).toBeNull();
});

test("a move is said relative to the page it passed, so another window's move is kept", () => {
  // On this screen Record reads Accounts, Transactions, Reports; Move Accounts down passes Transactions.
  const moved = pageMoveFrom(STANDARD_PAGE_LAYOUT, "accounts", 1);
  expect(moved).toEqual({ place: "after", other: "transactions" });
  // Meanwhile the other window put Reports first.
  const latest = { hidden: [], order: { record: ["reports", "accounts", "transactions"] } };
  expect(placePage(latest, "accounts", moved!)).toEqual({ hidden: [], order: { record: ["reports", "transactions", "accounts"] } });
  expect(pageMoveFrom(STANDARD_PAGE_LAYOUT, "accounts", 0)).toBeNull();
  expect(placePage(STANDARD_PAGE_LAYOUT, "settings", { place: "before", other: "notes" })).toBe("Settings and Help stay where they are.");
});

test("a link to a switched-off part names it, says it is hidden and kept, and where to show it: any hidden page, the two extras, and Yearly bills", () => {
  const text = (...a: Parameters<typeof switchedOffNote>) => { const n = switchedOffNote(...a); return n && `${n.said} ${n.again} Settings, Pages and layout.`; };
  expect(text("reports", null, ["reports"], true)).toBe("The Reports page is hidden from the sidebar. What you saved is kept. To show it again, go to Settings, Pages and layout.");
  expect(text("forecast", null, ["forecast"], true)).toBe("The Forecast page is hidden from the sidebar. What you saved is kept. To show it again, go to Settings, Pages and layout.");
  expect(text("goals", "wishlist", ["goals"], true)).toBe("Goals and wish list is switched off, so the Goals page is hidden from the sidebar. What you saved is kept. To show it again, turn Goals and wish list on in Settings, Pages and layout.");
  expect(text("whatif", null, ["whatif"], true)).toBe("What-ifs are switched off, so the What if page is hidden from the sidebar. What you saved is kept. To show it again, turn What-ifs on in Settings, Pages and layout.");
  expect(text("recurring", "yearly", [], false)).toBe("Yearly bills are switched off, so their cards are hidden here. Quarterly and yearly charges still show. What you saved is kept. To show it again, turn Yearly bills on in Settings, Pages and layout.");
  expect(switchedOffNote("recurring", "monthly", [], false)).toBeNull();
  expect(switchedOffNote("forecast", null, ["reports"], true)).toBeNull();
});
