// src/help/screens/layout.ts -- the help article for Settings, Pages and layout.
// Kept in its own file so the other help files stay as they are.
import type { HelpScreen } from "../types";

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
          "Under Features, switch Partner, Charity pot, Holidays, Yearly bills, Goals and wish list, What-ifs, or Tax estimate back on. All seven switches stay here even when off. Their saved data and figures are kept.",
          "Switch a page off to hide it. The change saves at once and the sidebar follows.",
          "Press Move up or Move down beside a page, or drag its handle, to change its place. A page moves only inside its own group.",
          "Press Put everything back to show every page in the standard order. The app asks first.",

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
];
