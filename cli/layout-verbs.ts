// cli/layout-verbs.ts -- the skl commands for what a household chooses: pages (here), and in later
// changes Dashboard cards, first steps and starter packs. Kept apart from app-verbs.ts, which hands
// this file its own helpers, so the two files do not import each other.
import { readFileSync, statSync } from "node:fs";
import type { AppContext } from "./app-verbs.js";
import { Refused } from "./sample-mode.js";
import { EXTRA_COMMAND_NAMES, EXTRA_LABELS, householdExtras, type ExtraId, type HouseholdFeatures } from "../src/domain/household-features.js";
import {
  resetPageLayout, pageResetWords, applyPageLayout, findPage, FIXED_PLACE, hidePage, showPage, type PageLayout,
} from "../src/domain/page-layout.js";
import { PAGES, type PageGroup } from "../src/domain/pages.js";
import { MAX_PACK_BYTES, PACK_WHERE_TO_FIND, packOutcomeWords, parsePackText, type PackAdditions } from "../src/domain/starter-pack.js";
import { isStarterFiling } from "../src/domain/setup-progress.js";
import type { FirstStepsView } from "../src/domain/first-steps.js";
import {
  DASHBOARD_SECTIONS, STANDARD_DASHBOARD_LAYOUT, findCard, findSection, hideCard, moveCard, resolveDashboard, showCard,
  type DashboardLayout,
} from "../src/domain/dashboard-layout.js";

export interface VerbTools {
  call<T>(ctx: AppContext, method: string, path: string, body?: unknown): Promise<T>;
  done(ctx: AppContext, text: string): void;
  flag(argv: string[], name: string): string | undefined;
  positional(argv: string[]): string[];
  /** Prints one JSON value for --json, the sample's answer wrapped with its banner. */
  json(ctx: AppContext, value: unknown): void;
}

/** The first line of every --dry-run answer from a command that changes something. */
export const DRY_RUN_NOTE = "This was a dry run, so nothing was changed.";

/** The first words this file answers to. */
export const LAYOUT_COMMANDS: readonly string[] = ["pages", "dashboard", "first-steps", "pack", "features"];

export const LAYOUT_USAGE = `Features
skl features list [--json]
skl features on|off "<extra>" [--dry-run]
Restore extras in Settings, Pages and layout, or with skl features on.

Pages
skl pages list [--json]
skl pages hide|show "<page>"
skl pages order record|plan|model "<page>" "<page>" ...
skl pages reset

Dashboard
skl dashboard list [--json]
skl dashboard hide|show "<card>"
skl dashboard order sections "<section>" "<section>" ...
skl dashboard order "<section>" "<card>" "<card>" ...
skl dashboard reset

First steps
skl first-steps
skl first-steps show|hide

Starter packs
skl pack list [--json]
skl pack check <file>                                       (file)
skl pack apply "<pack>" [--rules all|none]
A pack adds categories and store rules that are missing. It never removes or renames anything.`;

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

async function pagesVerb(words: string[], ctx: AppContext, tools: VerbTools, asJson: boolean): Promise<void> {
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
    if (asJson) {
      return tools.json(ctx, GROUPS.map((g) => ({
        group: g.label,
        pages: all.filter((x) => x.group === g.id).map((p) => ({ id: p.id, name: p.label, hidden: layout.hidden.includes(p.id) })),
      })));
    }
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
    const layout = await read();
    await write(resetPageLayout(layout));
    tools.done(ctx, pageResetWords(layout));
    return;
  }
  throw new Refused(LAYOUT_USAGE);
}

const DASHBOARD_LAYOUT_PATH = "/settings/dashboard-layout";

function cardWord(word: string | undefined) {
  const card = word === undefined ? null : findCard(word);
  if (!card) throw new Refused(`There is no Dashboard card called "${word ?? ""}". Run skl dashboard list.`);
  return card;
}

function sectionWord(word: string | undefined) {
  const section = word === undefined ? null : findSection(word);
  if (!section) throw new Refused(`There is no Dashboard section called "${word ?? ""}". Run skl dashboard list.`);
  return section;
}

async function dashboardVerb(words: string[], ctx: AppContext, tools: VerbTools, asJson: boolean): Promise<void> {
  const [, sub, ...rest] = words;
  const read = () => tools.call<DashboardLayout>(ctx, "GET", DASHBOARD_LAYOUT_PATH);
  const write = (layout: DashboardLayout) => tools.call<DashboardLayout>(ctx, "PUT", DASHBOARD_LAYOUT_PATH, layout);
  const hiddenPages = async () => {
    const pages = (await tools.call<PageLayout>(ctx, "GET", PAGE_LAYOUT_PATH)).hidden;
    const features = await tools.call<HouseholdFeatures>(ctx, "GET", "/settings/household-features");
    return features.yearlyBills === false ? [...pages, "yearly"] : pages;
  };
  const checked = (result: DashboardLayout | string): DashboardLayout => {
    if (typeof result === "string") throw new Refused(result);
    return result;
  };

  if (sub === "list" && rest.length === 0) {
    const layout = await read();
    const sections = resolveDashboard(layout, await hiddenPages());
    if (asJson) {
      return tools.json(ctx, sections.map((x) => ({
        id: x.id, name: x.label,
        cards: x.cards.map((c) => ({ id: c.id, name: c.label, hidden: c.hidden, hiddenWithPage: c.hiddenWithPage })),
      })));
    }
    for (const section of sections) {
      ctx.out(section.label);
      for (const card of section.cards) {
        const note = card.hiddenWithPage ? ` (hidden with the ${card.hiddenWithPage} page)` : card.hidden ? " (hidden)" : "";
        ctx.out(`  ${card.label}${note}`);
      }
    }
    return;
  }
  if ((sub === "hide" || sub === "show") && rest.length === 1) {
    const card = cardWord(rest[0]);
    const layout = await read();
    if (sub === "hide") {
      await write(checked(hideCard(layout, card.id)));
      tools.done(ctx, `${card.label} is hidden on the Dashboard. Customize on the Dashboard brings it back.`);
    } else {
      // A card whose page is hidden is shown anyway, so the page layout is read first.
      await write(checked(showCard(layout, card.id, await hiddenPages())));
      tools.done(ctx, `${card.label} is shown.`);
    }
    return;
  }
  if (sub === "order" && rest[0]?.trim().toLowerCase() === "sections" && rest.length >= 2) {
    const named = rest.slice(1).map(sectionWord);
    const ids = named.map((x) => x.id);
    if (ids.length !== DASHBOARD_SECTIONS.length || new Set(ids).size !== ids.length) {
      throw new Refused(`Name every section once: ${quotedList(DASHBOARD_SECTIONS.map((x) => x.label))}.`);
    }
    const layout = await read();
    await write({ ...layout, sections: ids });
    tools.done(ctx, `The Dashboard now reads: ${named.map((x) => x.label).join(", ")}.`);
    return;
  }
  if (sub === "order" && rest.length >= 2) {
    const section = sectionWord(rest[0]);
    const named = rest.slice(1).map(cardWord);
    for (const card of named) {
      if (!section.cards.some((c) => c.id === card.id)) throw new Refused(`"${card.label}" is not in ${section.label}.`);
    }
    const ids = named.map((c) => c.id);
    if (ids.length !== section.cards.length || new Set(ids).size !== ids.length) {
      throw new Refused(`Name every card in ${section.label} once: ${quotedList(section.cards.map((c) => c.label))}.`);
    }
    let next: DashboardLayout = await read();
    ids.forEach((id, i) => {
      next = checked(moveCard(next, section.id, id, i));
    });
    await write(next);
    tools.done(ctx, `${section.label} now reads: ${named.map((c) => c.label).join(", ")}.`);
    return;
  }
  if (sub === "reset" && rest.length === 0) {
    await write(STANDARD_DASHBOARD_LAYOUT);
    tools.done(ctx, "Every card is back in the standard order. A card that belongs to a hidden page stays hidden with that page.");
    return;
  }
  throw new Refused(LAYOUT_USAGE);
}

const FIRST_STEPS_PATH = "/settings/first-steps";

async function firstStepsVerb(words: string[], ctx: AppContext, tools: VerbTools): Promise<void> {
  const [, sub, ...rest] = words;
  if (sub === undefined && rest.length === 0) {
    const view = await tools.call<FirstStepsView>(ctx, "GET", "/first-steps");
    for (const step of view.steps) ctx.out(`${step.done ? "[x]" : "[ ]"} ${step.label}`);
    ctx.out(`${view.doneCount} of ${view.steps.length} done.`);
    if (!view.enabled || view.dismissed) ctx.out("The card is off. skl first-steps show turns it on.");
    return;
  }
  if ((sub === "show" || sub === "hide") && rest.length === 0) {
    // The server answers with the steps as they now read (nothing in a dry run).
    const view = await tools.call<FirstStepsView | undefined>(ctx, "PUT", FIRST_STEPS_PATH, { enabled: sub === "show" });
    if (sub === "hide") {
      tools.done(ctx, "The first steps card is off.");
    } else if (view && !view.show && view.steps.length > 0 && view.doneCount === view.steps.length) {
      tools.done(ctx, "The first steps card is switched on, but every step is already done, so the Dashboard does not show it.");
    } else if (view && !view.show) {
      tools.done(ctx, "The first steps card is switched on. It shows on the Dashboard once setup is finished.");
    } else {
      tools.done(ctx, "The first steps card is on.");
    }
    return;
  }
  throw new Refused(LAYOUT_USAGE);
}

interface PackSummary { id: string; name: string; description: string; builtIn: boolean; categoryCount: number; ruleCount: number; problem: string | null }
interface PackOutcome extends Partial<PackAdditions> { categoriesAdded: number; rulesAdded: number; groups: string; note: string | null }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Names in quotes, so a comma inside a name cannot blur where one ends and the next begins. */
const quotedList = (names: string[]) => names.map((n) => `"${n}"`).join(", ");
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

async function packVerb(argv: string[], words: string[], ctx: AppContext, tools: VerbTools): Promise<void> {
  const [, sub, ...rest] = words;
  if (sub === "check" && rest.length === 1) {
    // Reads the file here; no app is needed.
    let text: string;
    try {
      if (statSync(rest[0]).size > MAX_PACK_BYTES) throw new Refused("The file is larger than 256 KB.");
      text = readFileSync(rest[0], "utf8");
    } catch (e) {
      if (e instanceof Refused) throw e;
      throw new Refused(`The file "${rest[0]}" could not be read.`);
    }
    const pack = parsePackText(text);
    if (typeof pack === "string") throw new Refused(pack);
    ctx.out(`The pack "${pack.name}" is fine: ${plural(pack.categories.length, "category", "categories")}, ${plural(pack.rules.length, "rule", "rules")}, ${plural(pack.groups.length, "group", "groups")}.`);
    return;
  }
  if (sub === "list" && rest.length === 0) {
    const packs = await tools.call<PackSummary[]>(ctx, "GET", "/packs");
    if (argv.includes("--json")) return tools.json(ctx, packs);
    for (const p of packs) {
      ctx.out(p.problem
        ? `${p.name}: cannot be used. ${p.problem}`
        : `${p.name} (${p.id}): ${plural(p.categoryCount, "category", "categories")}, ${plural(p.ruleCount, "rule", "rules")}. ${p.description}`);
    }
    return;
  }
  if (sub === "apply" && rest.length === 1) {
    const rules = tools.flag(argv, "--rules") ?? "all";
    if (rules !== "all" && rules !== "none") throw new Refused("--rules is all or none.");
    const choice = rules === "all" ? "standard-rules" : "categories-only";
    if (!isStarterFiling(choice)) throw new Refused(LAYOUT_USAGE);
    const packs = await tools.call<PackSummary[]>(ctx, "GET", "/packs");
    const exact = packs.find((p) => p.id === rest[0]);
    const named = exact ? [] : packs.filter((p) => same(p.name, rest[0]));
    if (named.length > 1) throw new Refused(`More than one starter pack is called "${rest[0]}". Use its id from skl pack list.`);
    const pack = exact ?? named[0];
    if (!pack) throw new Refused(`There is no starter pack called "${rest[0]}". Run skl pack list.`);
    if (pack.problem) throw new Refused(pack.problem);
    const base = `/packs/${encodeURIComponent(pack.id)}`;
    // With --rules none, the rules line says so, so the preview reads differently from the default.
    const say = (o: PackOutcome, done: boolean): string[] => {
      const lines = packOutcomeWords(o, done);
      if (rules !== "none") return lines;
      const none = done ? "No rules for filing purchases were added, as --rules none asks." : "No rules for filing purchases would be added, as --rules none asks.";
      return o.categories && o.rules ? [lines[0], none] : [...lines, none];
    };
    const preview = await tools.call<PackOutcome>(ctx, "GET", `${base}/preview?choice=${choice}`);
    for (const line of say(preview, false)) ctx.out(line);
    if (preview.note) ctx.out(preview.note);
    // In a dry run the preview above is the answer: nothing is sent.
    if (ctx.dryRun) return ctx.out(DRY_RUN_NOTE);
    const result = await tools.call<PackOutcome | undefined>(ctx, "POST", `${base}/apply`, { choice });
    if (!result) return;
    ctx.out(`Applied "${pack.name}".`);
    for (const line of say(result, true)) ctx.out(line);
    if (result.note) ctx.out(result.note);
    // Where the new rules and categories show up, as the app's confirmation and result say.
    if (result.categoriesAdded > 0 || result.rulesAdded > 0) ctx.out(PACK_WHERE_TO_FIND);
    return;
  }
  throw new Refused(LAYOUT_USAGE);
}

/** Runs one layout verb. Returns false when the words are not one of ours. */
export async function runLayoutVerb(argv: string[], ctx: AppContext, tools: VerbTools): Promise<boolean> {
  const words = tools.positional(argv);
  if (words[0] === "features") {
    const [, action, word, ...rest] = words;
    const features = await tools.call<HouseholdFeatures>(ctx, "GET", "/settings/household-features");
    const pages = await tools.call<PageLayout>(ctx, "GET", PAGE_LAYOUT_PATH);
    if (action === "list" && word === undefined) {
      const extras = householdExtras(features, pages);
      if (argv.includes("--json")) {
        tools.json(ctx, (Object.keys(EXTRA_LABELS) as ExtraId[]).map((id) => ({ id, name: EXTRA_COMMAND_NAMES[id], on: extras[id] })));
        return true;
      }
      for (const id of Object.keys(EXTRA_LABELS) as ExtraId[]) ctx.out(`${EXTRA_COMMAND_NAMES[id]}: ${extras[id] ? "on" : "off"}`);
      return true;
    }
    const normalize = (s: string) => s.trim().toLowerCase().replace(/[- ]/g, "");
    const id = (Object.keys(EXTRA_LABELS) as ExtraId[]).find((id) => word && (normalize(id) === normalize(word) || normalize(EXTRA_LABELS[id]) === normalize(word) || normalize(EXTRA_COMMAND_NAMES[id]) === normalize(word) || id === "goals" && normalize(word) === "goals"));
    const hint = 'Run skl features list, or skl features on|off "<extra>".';
    if ((action === "on" || action === "off") && word !== undefined && !id && rest.length === 0) throw new Refused(`There is no extra called "${word}". ${hint}`);
    if (!id || (action !== "on" && action !== "off") || rest.length) throw new Refused(hint);
    const on = action === "on";
    if (id === "goals" || id === "whatif") {
      const next = on ? showPage(pages, id) : hidePage(pages, id);
      if (typeof next === "string") throw new Refused(next);
      await tools.call(ctx, "PUT", PAGE_LAYOUT_PATH, next);
    } else await tools.call(ctx, "PUT", "/settings/household-features", { ...features, [id]: on });
    tools.done(ctx, `${EXTRA_COMMAND_NAMES[id]} is ${on ? "on" : "off"}. Saved data and figures are kept.`);
    return true;
  }
  if (words[0] === "pages") {
    await pagesVerb(words, ctx, tools, argv.includes("--json"));
    return true;
  }
  if (words[0] === "dashboard") {
    await dashboardVerb(words, ctx, tools, argv.includes("--json"));
    return true;
  }
  if (words[0] === "first-steps") {
    await firstStepsVerb(words, ctx, tools);
    return true;
  }
  if (words[0] === "pack") {
    await packVerb(argv, words, ctx, tools);
    return true;
  }
  return false;
}
