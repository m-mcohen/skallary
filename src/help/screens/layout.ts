// src/help/screens/layout.ts -- the help articles for Settings, Pages and layout, and Settings, Starter packs.
// Kept in its own file so the other help files stay as they are.
import type { HelpScreen } from "../types";
import { PACK_WHERE_TO_FIND } from "../../domain/starter-pack";

export const LAYOUT_HELP: HelpScreen[] = [
  {
    key: "settings.layout",
    title: "Settings: Pages and layout",
    depth: "short",
    purpose:
      "Which pages do I want in the sidebar, and in what order? Switch a page off to take it out of the sidebar and out of the Help list. Move pages up or down, or drag them, to change the order inside their group.",
    answers: "Which pages do I want in the sidebar, and in what order?",
    termIds: ["page-answers", "help-panel", "help-section"],
    howTo: [
      {
        title: "How to use this page",
        steps: [
          "Switch a page off to hide it. The change saves at once and the sidebar follows. Under Features, the seven extras (Partner, Set-aside pot, Holidays, Yearly bills, Goals and wish list, What-ifs, and Tax estimate) stay listed even when off, and their saved data and figures are kept.",
          "Press Move up or Move down beside a page, or drag its handle, to change its place. A page moves only inside its own group.",
          "Press Put everything back to show every page in the standard order. The app asks first. Your feature choices stay as they are.",
          "To choose which cards show on the Dashboard, press Customize on the Dashboard.",
          "From the command line, skl pages list shows the order, and skl pages hide, show, order and reset change it. Each can preview a change without making it.",
        ],
      },
    ],
    limits: [
      "Hiding a page keeps all of its data. A link to a hidden page, such as a bookmark, still opens it.",
      "The Dashboard, Settings and Help cannot be hidden, and they keep their places.",
      "Pages stay in their own group: Record, Plan, Model, or the last group.",
      "If you hide What if while a what-if is on, a link to it stays in the banner under the top bar, next to Turn off.",
    ],
  },
  {
    key: "settings.packs",
    title: "Settings: Starter packs",
    depth: "short",
    purpose:
      "Add a starter pack after setup: its categories, and rules that file purchases at well-known stores for you. You see what it would add before anything changes.",
    answers: "What would a starter pack add, and how do I add it?",
    termIds: ["starter-pack", "planning-category", "rule"],
    howTo: [
      {
        title: "How to use this page",
        steps: [
          "Pick a starter pack. The standard US household pack comes first; packs you saved in the packs folder inside the app's data folder are listed after the built-in ones.",
          "Choose how much of it to use: categories with purchases at well-known stores filed for you, categories only, or categories and the stores you pick from a list.",
          "Read What it would add. It names each new category and each new store rule with the category it files under. With the store list, tick your stores and press the button under the list to see this.",
          "Press Add from this pack. The app asks first; press Add to make the change, or Cancel to change nothing.",
          "From the command line, skl pack list shows the packs and skl pack apply adds one. It can show what it would add without adding it.",
        ],
      },
    ],
    limits: [
      PACK_WHERE_TO_FIND,
      "A pack only adds. A category you already have, in any spelling of upper and lower case, is kept as it is, and a store that already has a rule is not given a second one.",
      "If the pack has its own lifestyle groups (the headings What if gathers spending lines under) and you have not saved your own, its groups become yours. No amounts change.",
      "With the Set-aside pot switched off, no pack adds the Charity category or a rule that files under it.",
    ],
  },
];
