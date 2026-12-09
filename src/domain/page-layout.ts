// src/domain/page-layout.ts -- which pages the sidebar shows, and in what order.
//
// One saved choice (the `page_layout` setting): the pages a household hid, and the order of
// pages inside each sidebar group. Pages never change groups, so the group labels stay true.
// Dashboard, Settings and Help can never be hidden, so nobody can lock themselves out, and
// they keep their places: Dashboard first in Record, Settings then Help last in the unlabeled group.
//
// Two readers of the same choice. pageLayoutFromSetting is lenient: it reads whatever is
// stored (bad text, a page from another version, a repeat) and repairs it, so the app always
// opens. cleanPageLayout is strict: it checks what a person is saving and answers in plain
// words what is wrong, saving nothing.
import { PAGES, type PageGroup, type PageRef } from "./pages";

export const PAGE_LAYOUT_KEY = "page_layout";

export interface PageLayout {
  /** Page ids that are hidden. */
  hidden: string[];
  /** Per group, the order of its movable pages. A page not named goes at the end. */
  order: Partial<Record<PageGroup, string[]>>;
}

export const STANDARD_PAGE_LAYOUT: PageLayout = { hidden: [], order: {} };

/** Goals and What if double as household extras, so putting the pages back never turns them on or off. */
export function resetPageLayout(layout: PageLayout): PageLayout {
  return { hidden: layout.hidden.filter((id) => id === "goals" || id === "whatif"), order: {} };
}

const listed = (names: string[]): string =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * What putting the pages back does, in plain words, for the layout as it is now: which hidden pages
 * come back, that every page returns to its standard place, and which stay hidden because they are
 * extras (Goals and What if are switched on and off with the extras, never by this).
 */
export function pageResetWords(layout: PageLayout): string {
  const after = resetPageLayout(layout);
  const label = (id: string) => pageById(id)?.label ?? id;
  const back = layout.hidden.filter((id) => !after.hidden.includes(id)).map(label);
  const kept = after.hidden.map(label);
  if (back.length === 0 && kept.length === 0 && Object.keys(layout.order).length === 0) {
    return "Nothing to put back: every page is shown, in its standard place in the sidebar.";
  }
  const words = [
    back.length ? `${listed(back)} ${back.length === 1 ? "is" : "are"} shown again in the sidebar.` : null,
    "Every page is in its standard place in the sidebar.",
    kept.length
      ? `${listed(kept)} ${kept.length === 1 ? "stays" : "stay"} hidden, because ${kept.length === 1 ? "it is an extra you switched" : "they are extras you switched"} off. Turn ${kept.length === 1 ? "it" : "them"} on in Settings, Pages and layout.`
      : null,
  ];
  return words.filter(Boolean).join(" ");
}

/** Where a hidden page or a switched-off extra is shown again; the note links these words. */
export const SHOW_AGAIN_PLACE = "Settings, Pages and layout";

/**
 * The note a direct link (a bookmark) shows when it opens a part that is switched off, or null when
 * that part is on. Any hidden page counts, not only the extras. `again` ends where the link to
 * SHOW_AGAIN_PLACE goes.
 */
export function switchedOffNote(section: string, tab: string | null, hidden: readonly string[], yearlyBills: boolean): { said: string; again: string } | null {
  const kept = "What you saved is kept.";
  if (hidden.includes(section)) {
    if (section === "goals") return { said: `Goals and wish list is switched off, so the Goals page is hidden from the sidebar. ${kept}`, again: "To show it again, turn Goals and wish list on in" };
    if (section === "whatif") return { said: `What-ifs are switched off, so the What if page is hidden from the sidebar. ${kept}`, again: "To show it again, turn What-ifs on in" };
    return { said: `The ${pageById(section)?.label ?? section} page is hidden from the sidebar. ${kept}`, again: "To show it again, go to" };
  }
  return section === "recurring" && tab === "yearly" && !yearlyBills
    ? { said: `Yearly bills are switched off, so their cards are hidden here. Quarterly and yearly charges still show. ${kept}`, again: "To show it again, turn Yearly bills on in" }
    : null;
}

/** Pages that cannot be hidden. */
export const ALWAYS_SHOWN: readonly string[] = ["dashboard", "settings", "help"];
/** Pages that keep their place: Dashboard first in Record, Settings and Help last, in that order. */
export const FIXED_PLACE: readonly string[] = ["dashboard", "settings", "help"];

const GROUPS: readonly PageGroup[] = ["record", "plan", "model", "other"];

function pageById(id: string): PageRef | undefined {
  return PAGES.find((p) => p.id === id);
}

function groupLabel(group: PageGroup): string {
  return { record: "Record", plan: "Plan", model: "Model", other: "the last group" }[group];
}

/** The plain refusal for hiding a page that must stay, or null when it may be hidden. */
function cannotHide(id: string): string | null {
  if (!ALWAYS_SHOWN.includes(id)) return null;
  return id === "dashboard" ? "The Dashboard cannot be hidden." : `${pageById(id)?.label ?? id} cannot be hidden.`;
}

/** Read a stored layout, repairing it: bad text, unknown, repeated and misplaced names are dropped. */
export function pageLayoutFromSetting(raw: string | null): PageLayout {
  if (raw === null) return { hidden: [], order: {} };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { hidden: [], order: {} };
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return { hidden: [], order: {} };
  const o = v as { hidden?: unknown; order?: unknown };
  const hidden: string[] = [];
  if (Array.isArray(o.hidden)) {
    for (const id of o.hidden) {
      if (typeof id === "string" && pageById(id) && !ALWAYS_SHOWN.includes(id) && !hidden.includes(id)) hidden.push(id);
    }
  }
  const order: Partial<Record<PageGroup, string[]>> = {};
  if (typeof o.order === "object" && o.order !== null && !Array.isArray(o.order)) {
    for (const group of GROUPS) {
      const list = (o.order as Record<string, unknown>)[group];
      if (!Array.isArray(list)) continue;
      const kept: string[] = [];
      for (const id of list) {
        const page = typeof id === "string" ? pageById(id) : undefined;
        if (page && page.group === group && !FIXED_PLACE.includes(page.id) && !kept.includes(page.id)) kept.push(page.id);
      }
      if (kept.length > 0) order[group] = kept;
    }
  }
  return { hidden, order };
}

/** Check a layout a person is saving. The string answer is the plain message; nothing is saved then. */
export function cleanPageLayout(raw: unknown): PageLayout | string {
  const bad = "The page layout is not in a form that can be saved.";
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return bad;
  const o = raw as { hidden?: unknown; order?: unknown };
  if (!Array.isArray(o.hidden)) return bad;
  const hidden: string[] = [];
  for (const id of o.hidden) {
    if (typeof id !== "string" || !pageById(id)) return `There is no page called "${String(id)}".`;
    const refusal = cannotHide(id);
    if (refusal) return refusal;
    if (hidden.includes(id)) return `${pageById(id)!.label} is listed twice.`;
    hidden.push(id);
  }
  const order: Partial<Record<PageGroup, string[]>> = {};
  const rawOrder = o.order ?? {};
  if (typeof rawOrder !== "object" || rawOrder === null || Array.isArray(rawOrder)) return bad;
  for (const [group, list] of Object.entries(rawOrder as Record<string, unknown>)) {
    if (!(GROUPS as readonly string[]).includes(group)) return `There is no page group called "${group}".`;
    if (!Array.isArray(list)) return bad;
    const kept: string[] = [];
    for (const id of list) {
      const page = typeof id === "string" ? pageById(id) : undefined;
      if (!page) return `There is no page called "${String(id)}".`;
      if (id === "dashboard") return "The Dashboard stays first.";
      if (FIXED_PLACE.includes(page.id)) return "Settings and Help stay where they are.";
      if (page.group !== group) return `${page.label} stays in ${groupLabel(page.group)}.`;
      if (kept.includes(page.id)) return `${page.label} is listed twice.`;
      kept.push(page.id);
    }
    if (kept.length > 0) order[group as PageGroup] = kept;
  }
  return { hidden, order };
}

/**
 * The pages in layout order. `all` is every page; `shown` leaves out the hidden ones.
 * Groups keep the order they first occur in `pages`. A page the layout does not name goes at the
 * end of its group, ahead of Settings and Help.
 */
export function applyPageLayout<T extends { id: string; group: string }>(
  pages: readonly T[],
  layout: PageLayout,
): { all: T[]; shown: T[] } {
  const groups: string[] = [];
  for (const p of pages) if (!groups.includes(p.group)) groups.push(p.group);
  const all: T[] = [];
  for (const group of groups) {
    const inGroup = pages.filter((p) => p.group === group);
    const saved = layout.order[group as PageGroup] ?? [];
    const movable = inGroup.filter((p) => !FIXED_PLACE.includes(p.id));
    const named = saved.map((id) => movable.find((p) => p.id === id)).filter((p): p is T => p !== undefined);
    const rest = movable.filter((p) => !named.includes(p));
    const first = inGroup.filter((p) => p.id === "dashboard");
    const last = FIXED_PLACE.filter((id) => id !== "dashboard")
      .map((id) => inGroup.find((p) => p.id === id))
      .filter((p): p is T => p !== undefined);
    all.push(...first, ...named, ...rest, ...last);
  }
  const hidden = layout.hidden.filter((id) => !ALWAYS_SHOWN.includes(id));
  return { all, shown: all.filter((p) => !hidden.includes(p.id)) };
}

export function hidePage(layout: PageLayout, id: string): PageLayout | string {
  if (!pageById(id)) return `There is no page called "${id}".`;
  const refusal = cannotHide(id);
  if (refusal) return refusal;
  if (layout.hidden.includes(id)) return layout;
  return { ...layout, hidden: [...layout.hidden, id] };
}

export function showPage(layout: PageLayout, id: string): PageLayout | string {
  if (!pageById(id)) return `There is no page called "${id}".`;
  return { ...layout, hidden: layout.hidden.filter((h) => h !== id) };
}

/** Move a page to `toIndex` among the movable pages of its own group. */
export function movePage(layout: PageLayout, id: string, toIndex: number): PageLayout | string {
  const page = pageById(id);
  if (!page) return `There is no page called "${id}".`;
  if (id === "dashboard") return "The Dashboard stays first.";
  if (FIXED_PLACE.includes(id)) return "Settings and Help stay where they are.";
  const current = applyPageLayout(PAGES, layout)
    .all.filter((p) => p.group === page.group && !FIXED_PLACE.includes(p.id))
    .map((p) => p.id);
  const without = current.filter((x) => x !== id);
  const at = Math.max(0, Math.min(without.length, Math.trunc(toIndex)));
  without.splice(at, 0, id);
  return { ...layout, order: { ...layout.order, [page.group]: without } };
}

/** The movable pages of a group, in the order `layout` shows them. */
function groupOrder(layout: PageLayout, group: PageGroup): string[] {
  return applyPageLayout(PAGES, layout)
    .all.filter((p) => p.group === group && !FIXED_PLACE.includes(p.id))
    .map((p) => p.id);
}

export interface PageMove {
  place: "before" | "after";
  other: string;
}

/**
 * A move to `toIndex` among the movable pages of its group, as `layout` shows them, said as "just
 * before" or "just after" the page it passed. null when the page does not move or cannot.
 */
export function pageMoveFrom(layout: PageLayout, id: string, toIndex: number): PageMove | null {
  const page = pageById(id);
  if (!page || FIXED_PLACE.includes(id)) return null;
  const order = groupOrder(layout, page.group);
  const from = order.indexOf(id);
  const to = Math.max(0, Math.min(order.length - 1, Math.trunc(toIndex)));
  if (from < 0 || to === from) return null;
  return { place: to < from ? "before" : "after", other: order[to] };
}

/**
 * Put a page just before or just after another page of its group. Only that page moves: the others
 * keep the order `layout` has, so a move another window saved is kept.
 */
export function placePage(layout: PageLayout, id: string, move: PageMove): PageLayout | string {
  const page = pageById(id);
  if (!page) return `There is no page called "${id}".`;
  if (id === "dashboard") return "The Dashboard stays first.";
  if (FIXED_PLACE.includes(id)) return "Settings and Help stay where they are.";
  const order = groupOrder(layout, page.group);
  if (id === move.other || !order.includes(move.other)) return layout;
  const without = order.filter((x) => x !== id);
  const at = without.indexOf(move.other);
  without.splice(move.place === "before" ? at : at + 1, 0, id);
  return { ...layout, order: { ...layout.order, [page.group]: without } };
}

/** The page a word names: its id or its label, ignoring case and outer spaces. */
export function findPage(word: string): PageRef | null {
  const w = word.trim().toLowerCase();
  if (!w) return null;
  return PAGES.find((p) => p.id === w || p.label.toLowerCase() === w) ?? null;
}
