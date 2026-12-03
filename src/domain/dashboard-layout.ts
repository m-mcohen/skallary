// src/domain/dashboard-layout.ts -- which Dashboard cards show, and in what order.
//
// One saved choice (the `dashboard_layout` setting): the cards a household hid, the order of the
// sections, and the order of cards inside a section. A card never moves to another section. The
// month bar is always first and the footer line always last; neither is in this list.
//
// A card whose page is hidden (the Goals card when Goals is hidden) is hidden with it, unless the
// household chose to show it anyway (`shownAnyway`).
//
// Two readers of the same choice, as in page-layout.ts: dashboardLayoutFromSetting is lenient (the
// app always opens), cleanDashboardLayout is strict (answers in plain words, saves nothing).
import { PAGES } from "./pages";

export const DASHBOARD_LAYOUT_KEY = "dashboard_layout";

export interface DashCard {
  id: string;
  label: string;
  /** The page this card belongs to, when hiding that page hides the card. */
  page: string | null;
}

export interface DashSection {
  id: string;
  label: string;
  cards: readonly DashCard[];
}

/** The sections, in today's order. */
export const DASHBOARD_SECTIONS: readonly DashSection[] = [
  { id: "chart", label: "Spending chart", cards: [{ id: "chart", label: "Spending chart", page: null }] },
  {
    id: "spending-income",
    label: "This month and income",
    cards: [
      { id: "this-month", label: "This month", page: null },
      { id: "income", label: "Income", page: null },
    ],
  },
  { id: "waiting", label: "Waiting on you", cards: [{ id: "waiting", label: "Waiting on you", page: "transactions" }] },
  { id: "yearly", label: "Yearly bills coming up", cards: [{ id: "yearly", label: "Yearly bills coming up", page: "recurring" }] },
  {
    id: "tiles",
    label: "Figures",
    cards: [
      { id: "drawable", label: "Drawable", page: null },
      { id: "burn", label: "Monthly budget", page: null },
      { id: "held-back", label: "Held back", page: null },
      { id: "trailing", label: "Average spent, last 12 months", page: null },
    ],
  },
  { id: "recurring", label: "Recurring", cards: [{ id: "recurring", label: "Recurring", page: "recurring" }] },
  { id: "goals", label: "Goals", cards: [{ id: "goals", label: "Goals", page: "goals" }] },
  {
    id: "budget",
    label: "Budget figures",
    cards: [
      { id: "fixed-costs", label: "Fixed costs", page: "budget" },
      { id: "variable-costs", label: "Variable costs", page: "budget" },
    ],
  },
];

export interface DashboardLayout {
  /** Card ids that are hidden. */
  hidden: string[];
  /** Card ids shown although their page is hidden. */
  shownAnyway: string[];
  /** Section ids in order. A section not named goes after the named ones, in standard order. */
  sections: string[];
  /** Per section, its card order. A card not named goes after the named ones, in standard order. */
  cards: Record<string, string[]>;
}

export const STANDARD_DASHBOARD_LAYOUT: DashboardLayout = { hidden: [], shownAnyway: [], sections: [], cards: {} };

export interface ResolvedCard {
  id: string;
  label: string;
  hidden: boolean;
  /** The page label when the card is hidden only because its page is hidden. */
  hiddenWithPage: string | null;
}

export interface ResolvedSection {
  id: string;
  label: string;
  cards: ResolvedCard[];
  /** False when every card is hidden: the section takes no space. */
  shown: boolean;
}

function sectionById(id: string): DashSection | undefined {
  return DASHBOARD_SECTIONS.find((s) => s.id === id);
}

function cardById(id: string): { card: DashCard; section: DashSection } | undefined {
  for (const section of DASHBOARD_SECTIONS) {
    const card = section.cards.find((c) => c.id === id);
    if (card) return { card, section };
  }
  return undefined;
}

function pageLabel(id: string): string {
  return PAGES.find((p) => p.id === id)?.label ?? id;
}

function empty(): DashboardLayout {
  return { hidden: [], shownAnyway: [], sections: [], cards: {} };
}

function readCardIds(list: unknown): string[] {
  const out: string[] = [];
  if (Array.isArray(list)) for (const id of list) if (typeof id === "string" && cardById(id) && !out.includes(id)) out.push(id);
  return out;
}

/** Read a stored layout, repairing it: bad text, unknown, repeated and misplaced names are dropped. */
export function dashboardLayoutFromSetting(raw: string | null): DashboardLayout {
  if (raw === null) return empty();
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return empty();
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return empty();
  const o = v as { hidden?: unknown; shownAnyway?: unknown; sections?: unknown; cards?: unknown };
  const sections: string[] = [];
  if (Array.isArray(o.sections)) {
    for (const id of o.sections) if (typeof id === "string" && sectionById(id) && !sections.includes(id)) sections.push(id);
  }
  const cards: Record<string, string[]> = {};
  if (typeof o.cards === "object" && o.cards !== null && !Array.isArray(o.cards)) {
    for (const section of DASHBOARD_SECTIONS) {
      const kept = readCardIds((o.cards as Record<string, unknown>)[section.id]).filter((id) =>
        section.cards.some((c) => c.id === id),
      );
      if (kept.length > 0) cards[section.id] = kept;
    }
  }
  return { hidden: readCardIds(o.hidden), shownAnyway: readCardIds(o.shownAnyway), sections, cards };
}

/** Check a layout a person is saving. The string answer is the plain message; nothing is saved then. */
export function cleanDashboardLayout(raw: unknown): DashboardLayout | string {
  const bad = "The Dashboard layout is not in a form that can be saved.";
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return bad;
  const o = raw as { hidden?: unknown; shownAnyway?: unknown; sections?: unknown; cards?: unknown };
  if (!Array.isArray(o.hidden)) return bad;
  const cardList = (list: unknown): string[] | string => {
    if (list === undefined) return [];
    if (!Array.isArray(list)) return bad;
    const out: string[] = [];
    for (const id of list) {
      const found = typeof id === "string" ? cardById(id) : undefined;
      if (!found) return `There is no Dashboard card called "${String(id)}".`;
      if (out.includes(found.card.id)) return `${found.card.label} is listed twice.`;
      out.push(found.card.id);
    }
    return out;
  };
  const hidden = cardList(o.hidden);
  if (typeof hidden === "string") return hidden;
  const shownAnyway = cardList(o.shownAnyway);
  if (typeof shownAnyway === "string") return shownAnyway;
  const sections: string[] = [];
  if (o.sections !== undefined) {
    if (!Array.isArray(o.sections)) return bad;
    for (const id of o.sections) {
      const section = typeof id === "string" ? sectionById(id) : undefined;
      if (!section) return `There is no Dashboard section called "${String(id)}".`;
      if (sections.includes(section.id)) return `${section.label} is listed twice.`;
      sections.push(section.id);
    }
  }
  const cards: Record<string, string[]> = {};
  if (o.cards !== undefined) {
    if (typeof o.cards !== "object" || o.cards === null || Array.isArray(o.cards)) return bad;
    for (const [sectionId, list] of Object.entries(o.cards as Record<string, unknown>)) {
      const section = sectionById(sectionId);
      if (!section) return `There is no Dashboard section called "${sectionId}".`;
      if (!Array.isArray(list)) return bad;
      const kept: string[] = [];
      for (const id of list) {
        const found = typeof id === "string" ? cardById(id) : undefined;
        if (!found) return `There is no Dashboard card called "${String(id)}".`;
        if (found.section.id !== section.id) return `"${found.card.label}" is not in ${section.label}.`;
        if (kept.includes(found.card.id)) return `${found.card.label} is listed twice.`;
        kept.push(found.card.id);
      }
      if (kept.length > 0) cards[section.id] = kept;
    }
  }
  return { hidden, shownAnyway, sections, cards };
}

function orderedSectionIds(layout: DashboardLayout): string[] {
  const named = layout.sections.filter((id) => sectionById(id));
  return [...named, ...DASHBOARD_SECTIONS.map((s) => s.id).filter((id) => !named.includes(id))];
}

function orderedCardIds(layout: DashboardLayout, section: DashSection): string[] {
  const named = (layout.cards[section.id] ?? []).filter((id) => section.cards.some((c) => c.id === id));
  return [...named, ...section.cards.map((c) => c.id).filter((id) => !named.includes(id))];
}

/** The sections and cards as the Dashboard shows them, in layout order, with what is hidden and why. */
export function resolveDashboard(layout: DashboardLayout, hiddenPages: readonly string[]): ResolvedSection[] {
  return orderedSectionIds(layout).map((sectionId) => {
    const section = sectionById(sectionId)!;
    const cards = orderedCardIds(layout, section).map((cardId): ResolvedCard => {
      const card = section.cards.find((c) => c.id === cardId)!;
      const byChoice = layout.hidden.includes(card.id);
      const byPage = !byChoice && card.page !== null && hiddenPages.includes(card.page) && !layout.shownAnyway.includes(card.id);
      return {
        id: card.id,
        label: card.label,
        hidden: byChoice || byPage,
        hiddenWithPage: byPage ? pageLabel(card.page!) : null,
      };
    });
    return { id: section.id, label: section.label, cards, shown: cards.some((c) => !c.hidden) };
  });
}

function noCard(id: string): string {
  return `There is no Dashboard card called "${id}".`;
}

export function hideCard(layout: DashboardLayout, cardId: string): DashboardLayout | string {
  if (!cardById(cardId)) return noCard(cardId);
  return {
    ...layout,
    hidden: layout.hidden.includes(cardId) ? layout.hidden : [...layout.hidden, cardId],
    shownAnyway: layout.shownAnyway.filter((id) => id !== cardId),
  };
}

/** Show a card. When its page is hidden it is shown anyway (remembered in `shownAnyway`). */
export function showCard(layout: DashboardLayout, cardId: string, hiddenPages: readonly string[]): DashboardLayout | string {
  const found = cardById(cardId);
  if (!found) return noCard(cardId);
  const needsAnyway = found.card.page !== null && hiddenPages.includes(found.card.page);
  return {
    ...layout,
    hidden: layout.hidden.filter((id) => id !== cardId),
    shownAnyway: needsAnyway && !layout.shownAnyway.includes(cardId) ? [...layout.shownAnyway, cardId] : layout.shownAnyway,
  };
}

export function moveSection(layout: DashboardLayout, sectionId: string, toIndex: number): DashboardLayout | string {
  if (!sectionById(sectionId)) return `There is no Dashboard section called "${sectionId}".`;
  const without = orderedSectionIds(layout).filter((id) => id !== sectionId);
  without.splice(Math.max(0, Math.min(without.length, Math.trunc(toIndex))), 0, sectionId);
  return { ...layout, sections: without };
}

export function moveCard(layout: DashboardLayout, sectionId: string, cardId: string, toIndex: number): DashboardLayout | string {
  const section = sectionById(sectionId);
  if (!section) return `There is no Dashboard section called "${sectionId}".`;
  const found = cardById(cardId);
  if (!found) return noCard(cardId);
  if (found.section.id !== section.id) return `"${found.card.label}" is not in ${section.label}.`;
  const without = orderedCardIds(layout, section).filter((id) => id !== cardId);
  without.splice(Math.max(0, Math.min(without.length, Math.trunc(toIndex))), 0, cardId);
  return { ...layout, cards: { ...layout.cards, [section.id]: without } };
}

function norm(word: string): string {
  return word.trim().toLowerCase();
}

/** The card a word names: its id or its label, ignoring case and outer spaces. */
export function findCard(word: string): DashCard | null {
  const w = norm(word);
  if (!w) return null;
  for (const s of DASHBOARD_SECTIONS) {
    const c = s.cards.find((x) => x.id === w || x.label.toLowerCase() === w);
    if (c) return c;
  }
  return null;
}

/** The section a word names: its id or its label, ignoring case and outer spaces. */
export function findSection(word: string): DashSection | null {
  const w = norm(word);
  if (!w) return null;
  return DASHBOARD_SECTIONS.find((s) => s.id === w || s.label.toLowerCase() === w) ?? null;
}

/**
 * What the person changed in Customize, laid on top of the layout saved now. `base` is the layout
 * Customize opened with and `draft` is what the person ended with. Only what differs between those two
 * is applied to `current`, so a change another window saved in the meantime is kept.
 */
export function applyDashboardDraft(
  base: DashboardLayout,
  draft: DashboardLayout,
  current: DashboardLayout,
  hiddenPages: readonly string[],
): DashboardLayout | string {
  const same = (a: DashboardLayout, b: DashboardLayout) => JSON.stringify(a) === JSON.stringify(b);
  if (same(draft, base)) return current; // Nothing was changed here, so nothing of another window's is touched.
  if (same(draft, STANDARD_DASHBOARD_LAYOUT)) return STANDARD_DASHBOARD_LAYOUT; // Put everything back.
  const before = resolveDashboard(base, hiddenPages);
  const after = resolveDashboard(draft, hiddenPages);
  let next: DashboardLayout = current;
  const step = (result: DashboardLayout | string): string | null => {
    if (typeof result === "string") return result;
    next = result;
    return null;
  };
  const beforeCards = new Map(before.flatMap((s) => s.cards).map((c) => [c.id, c.hidden]));
  for (const card of after.flatMap((s) => s.cards)) {
    if (beforeCards.get(card.id) === card.hidden) continue;
    const refused = step(card.hidden ? hideCard(next, card.id) : showCard(next, card.id, hiddenPages));
    if (refused) return refused;
  }
  const sectionOrder = (list: ResolvedSection[]) => list.map((s) => s.id).join(",");
  if (sectionOrder(before) !== sectionOrder(after)) {
    for (const [i, section] of after.entries()) {
      const refused = step(moveSection(next, section.id, i));
      if (refused) return refused;
    }
  }
  for (const section of after) {
    const old = before.find((s) => s.id === section.id);
    if (old && old.cards.map((c) => c.id).join(",") === section.cards.map((c) => c.id).join(",")) continue;
    for (const [i, card] of section.cards.entries()) {
      const refused = step(moveCard(next, section.id, card.id, i));
      if (refused) return refused;
    }
  }
  return next;
}
