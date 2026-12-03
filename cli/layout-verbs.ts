// cli/layout-verbs.ts -- the skl commands for what a household chooses: pages (here), and in later
// changes Dashboard cards, first steps and starter packs. Kept apart from app-verbs.ts, which hands
// this file its own helpers, so the two files do not import each other.
import type { AppContext } from "./app-verbs.js";
import { Refused } from "./sample-mode.js";
import {
  STANDARD_PAGE_LAYOUT, applyPageLayout, findPage, FIXED_PLACE, hidePage, showPage, type PageLayout,
} from "../src/domain/page-layout.js";
import { PAGES, type PageGroup } from "../src/domain/pages.js";

export interface VerbTools {
  call<T>(ctx: AppContext, method: string, path: string, body?: unknown): Promise<T>;
  done(ctx: AppContext, text: string): void;
  flag(argv: string[], name: string): string | undefined;
  positional(argv: string[]): string[];
}

/** The first words this file answers to. */
export const LAYOUT_COMMANDS: readonly string[] = ["pages"];

export const LAYOUT_USAGE = `Pages
skl pages list
skl pages hide|show "<page>"
skl pages order record|plan|model "<page>" "<page>" ...
skl pages reset`;

const PAGE_LAYOUT_PATH = "/settings/page-layout";
const GROUPS: { id: PageGroup; label: string }[] = [
  { id: "record", label: "Record" },
  { id: "plan", label: "Plan" },
  { id: "model", label: "Model" },
  { id: "other", label: "Everything else" },
];

function pageWord(word: string | undefined) {
  const page = word === undefined ? null : findPage(word);
  if (!page) throw new Refused(`There is no page called "${word ?? ""}". Run skl pages list.`);
  return page;
}

async function pagesVerb(words: string[], ctx: AppContext, tools: VerbTools): Promise<void> {
  const [, sub, ...rest] = words;
  const read = () => tools.call<PageLayout>(ctx, "GET", PAGE_LAYOUT_PATH);
  const write = (layout: PageLayout) => tools.call<PageLayout>(ctx, "PUT", PAGE_LAYOUT_PATH, layout);
  const checked = (result: PageLayout | string): PageLayout => {
    if (typeof result === "string") throw new Refused(result);
    return result;
  };

  if (sub === "list" && rest.length === 0) {
    const layout = await read();
    const { all } = applyPageLayout(PAGES, layout);
    for (const g of GROUPS) {
      ctx.out(g.label);
      for (const p of all.filter((x) => x.group === g.id)) ctx.out(`  ${p.label}${layout.hidden.includes(p.id) ? " (hidden)" : ""}`);
    }
    return;
  }
  if ((sub === "hide" || sub === "show") && rest.length === 1) {
    const page = pageWord(rest[0]);
    const layout = await read();
    await write(checked(sub === "hide" ? hidePage(layout, page.id) : showPage(layout, page.id)));
    tools.done(
      ctx,
      sub === "hide"
        ? `${page.label} is hidden. Its data is kept, and Settings, Pages and layout brings it back.`
        : `${page.label} is shown.`,
    );
    return;
  }
  if (sub === "order" && rest.length >= 2) {
    const group = GROUPS.find((g) => g.id === rest[0].trim().toLowerCase() && g.id !== "other");
    if (!group) throw new Refused(`There is no page group called "${rest[0]}". Use record, plan or model.`);
    const layout = await read();
    const current = applyPageLayout(PAGES, layout).all.filter((p) => p.group === group.id && !FIXED_PLACE.includes(p.id));
    const named = rest.slice(1).map(pageWord);
    const ids = named.map((p) => p.id);
    const sameSet = ids.length === current.length && current.every((p) => ids.includes(p.id)) && new Set(ids).size === ids.length;
    if (!sameSet) throw new Refused(`Name every page in ${group.label} once: ${current.map((p) => p.label).join(", ")}.`);
    await write({ ...layout, order: { ...layout.order, [group.id]: ids } });
    const after = applyPageLayout(PAGES, { ...layout, order: { ...layout.order, [group.id]: ids } }).all.filter((p) => p.group === group.id);
    tools.done(ctx, `${group.label} now reads: ${after.map((p) => p.label).join(", ")}.`);
    return;
  }
  if (sub === "reset" && rest.length === 0) {
    await write(STANDARD_PAGE_LAYOUT);
    tools.done(ctx, "Every page is shown, in the standard order.");
    return;
  }
  throw new Refused(LAYOUT_USAGE);
}

/** Runs one layout verb. Returns false when the words are not one of ours. */
export async function runLayoutVerb(argv: string[], ctx: AppContext, tools: VerbTools): Promise<boolean> {
  const words = tools.positional(argv);
  if (words[0] === "pages") {
    await pagesVerb(words, ctx, tools);
    return true;
  }
  return false;
}
