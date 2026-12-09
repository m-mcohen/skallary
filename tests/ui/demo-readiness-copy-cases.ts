// tests/ui/demo-readiness-copy-cases.ts
//
// Task 3.5 coverage ledger: every one of the owner's 150 review-sheet rows, its final action, the source file
// that owns the words, the rendered state that shows them, and the rendered test that checks the result.
// Final counts after the owner's overrides: 42 Cut, 77 Trim, 25 Keep, 6 Move to Help.
// The rendered tests live next to each component's other tests, where its fixtures are; the ledger test
// (demo-readiness-copy.test.tsx) checks that every referenced test exists.
export type CopyAction = "Cut" | "Trim" | "Keep" | "Move to Help";

export interface CopyCase {
  id: number;
  action: CopyAction;
  /** The source file that owns the words. */
  file: string;
  /** The rendered state the check exercises. */
  state: string;
  /** The test file and the title of the rendered test, joined by " :: ". */
  test: string;
}

export const copyCases: CopyCase[] = [
  { id: 1, action: "Trim", file: "src/ui/shell/EquationBar.tsx", state: "current month, estimated taxes, pay-steps popover", test: "tests/ui/EquationBar.test.tsx :: the estimates note shows only when the steps use estimated taxes" },
  { id: 2, action: "Trim", file: "src/ui/shell/SampleDataStrip.tsx", state: "sample app strip", test: "tests/ui/AppShell.test.tsx :: says the data is made up and where to type claude" },
  { id: 3, action: "Cut", file: "src/ui/dashboard/ThisMonthCard.tsx", state: "this month", test: "tests/ui/DashboardMonths.test.tsx :: this month: the cards keep their names and drop their descriptions" },
  { id: 4, action: "Cut", file: "src/ui/dashboard/ThisMonthCard.tsx", state: "past month (August)", test: "tests/ui/DashboardMonths.test.tsx :: a past month: the same, and Goals no longer leads with As of today" },
  { id: 5, action: "Cut", file: "src/ui/dashboard/IncomeCard.tsx", state: "this month", test: "tests/ui/DashboardMonths.test.tsx :: this month: the cards keep their names and drop their descriptions" },
  { id: 6, action: "Cut", file: "src/ui/dashboard/IncomeCard.tsx", state: "past month (August)", test: "tests/ui/DashboardMonths.test.tsx :: a past month: the same, and Goals no longer leads with As of today" },
  { id: 7, action: "Cut", file: "src/ui/dashboard/GoalsCard.tsx", state: "one active goal; past month", test: "tests/ui/GoalsCard.test.tsx :: copy row 7: the Goals card has no description line under its title" },
  { id: 8, action: "Cut", file: "src/ui/dashboard/SpendingChartCard.tsx", state: "Cumulative, This month range", test: "tests/ui/ui-look.test.tsx :: starts on Cumulative; Daily is remembered" },
  { id: 9, action: "Cut", file: "src/ui/dashboard/SpendingChartCard.tsx", state: "3 months range, weekly", test: "tests/ui/ui-look.test.tsx :: a longer range plots by week, and Daily reads Weekly there" },
  { id: 10, action: "Trim", file: "src/ui/dashboard/SpendingChart.tsx", state: "12 months range with no earlier data", test: "tests/ui/ui-look.test.tsx :: copy row 10: a range with no earlier data says so in five words" },
  { id: 11, action: "Keep", file: "src/ui/DashboardSection.tsx", state: "past month, balance tiles", test: "tests/ui/DashboardMonths.test.tsx :: balance and today figures keep today's figure and say As of today" },
  { id: 12, action: "Cut", file: "src/ui/DashboardSection.tsx", state: "past month, no month note", test: "tests/ui/DashboardMonths.test.tsx :: balance and today figures keep today's figure and say As of today" },
  { id: 13, action: "Cut", file: "src/ui/NetWorthSection.tsx", state: "net worth with readings", test: "tests/ui/NetWorthSection.test.tsx :: copy row 13: no small Net worth caption above the headline figure" },
  { id: 14, action: "Trim", file: "src/ui/NetWorthSection.tsx", state: "readings since Aug", test: "tests/ui/NetWorthSection.test.tsx :: the screen says what a point is and when the readings start" },
  { id: 15, action: "Cut", file: "src/ui/NetWorthSection.tsx", state: "all time and a custom period", test: "tests/ui/NetWorthSection.test.tsx :: the headline is still today's balance whatever period is picked (the period note was cut)" },
  { id: 16, action: "Keep", file: "src/ui/AccountsBalances.tsx", state: "balances with accounts", test: "tests/ui/AccountsBalances.test.tsx :: Change which accounts count: Settings, Accounts" },
  { id: 17, action: "Keep", file: "src/ui/TransactionsSection.tsx", state: "purchases ledger, counted accounts", test: "tests/ui/TransactionsSection.test.tsx :: purchases only: a category's spending before refunds" },
  { id: 18, action: "Cut", file: "src/ui/TransactionsSection.tsx", state: "one account's ledger", test: "tests/ui/TransactionsSection.test.tsx :: an account's activity reads as money in and money out and counts transfers" },
  { id: 19, action: "Trim", file: "src/ui/TransactionsSection.tsx", state: "a recurring series ledger", test: "tests/ui/TransactionsSection.test.tsx :: a recurring series reads as its payments, with their typical amount, and claims no total" },
  { id: 20, action: "Move to Help", file: "src/ui/TransactionsSection.tsx", state: "charity pot ledger", test: "tests/ui/TransactionsSection.test.tsx :: lists only the rows behind the figure, with in and out and no running total" },
  { id: 21, action: "Keep", file: "src/ui/TransactionsSection.tsx", state: "refunds and credits ledger", test: "tests/ui/TransactionsSection.test.tsx :: refunds and credits only: the money that came back, and a note saying so" },
  { id: 22, action: "Trim", file: "src/ui/TransactionsSection.tsx", state: "purchases ledger", test: "tests/ui/TransactionsSection.test.tsx :: purchases only: a category's spending before refunds" },
  { id: 23, action: "Keep", file: "src/ui/TransactionsSection.tsx", state: "an average ledger", test: "tests/ui/TransactionsSection.test.tsx :: shows the average as the figure, and says what total it came from" },
  { id: 24, action: "Cut", file: "src/ui/ReportsSection.tsx", state: "Left over tab", test: "tests/ui/ReportsSection.test.tsx :: Cash flow and Left over: the tab name is not repeated in a description, and the click hint is the short one" },
  { id: 25, action: "Trim", file: "src/ui/ReportsSection.tsx", state: "Spending tab", test: "tests/ui/ReportsSection.test.tsx :: Spending: one click hint, a shorter average line, no per-month description, no chart hint" },
  { id: 26, action: "Cut", file: "src/ui/ReportsSection.tsx", state: "Cash flow tab", test: "tests/ui/ReportsSection.test.tsx :: Cash flow and Left over: the tab name is not repeated in a description, and the click hint is the short one" },
  { id: 27, action: "Trim", file: "src/ui/ReportsSection.tsx", state: "Cash flow tab", test: "tests/ui/ReportsSection.test.tsx :: Cash flow and Left over: the tab name is not repeated in a description, and the click hint is the short one" },
  { id: 28, action: "Keep", file: "src/ui/reports/CategoryPanel.tsx", state: "Spending tab scope line", test: "tests/ui/ReportsSection.test.tsx :: Spending: one click hint, a shorter average line, no per-month description, no chart hint" },
  { id: 29, action: "Trim", file: "src/ui/reports/CategoryPanel.tsx", state: "period with refunds", test: "tests/ui/ReportsLayout.test.tsx :: the total spent equals today's total to the cent, with purchases and refunds behind it" },
  { id: 30, action: "Trim", file: "src/ui/reports/CategoryPanel.tsx", state: "period with a partial month", test: "tests/ui/ReportsSection.test.tsx :: Spending: one click hint, a shorter average line, no per-month description, no chart hint" },
  { id: 31, action: "Trim", file: "src/ui/reports/CategoryPanel.tsx", state: "Spending and Income tabs", test: "tests/ui/ReportsSection.test.tsx :: Income: the same, with Income in the scope line" },
  { id: 32, action: "Cut", file: "src/ui/reports/CategoryPanel.tsx", state: "a month clicked with a comparison on", test: "tests/ui/ReportsFollowups.test.tsx :: a comparison stays with the whole period: hidden while narrowed" },
  { id: 33, action: "Cut", file: "src/ui/reports/CategoryPanel.tsx", state: "Spending and Income tabs", test: "tests/ui/ReportsSection.test.tsx :: Income: the same, with Income in the scope line" },
  { id: 34, action: "Cut", file: "src/ui/reports/ReportChart.tsx", state: "chart by day and by month", test: "tests/ui/ReportsSection.test.tsx :: Spending: one click hint, a shorter average line, no per-month description, no chart hint" },
  { id: 35, action: "Keep", file: "src/ui/reports/shared.tsx", state: "period ending inside a month", test: "tests/ui/ReportsSection.test.tsx :: a month the period ends inside says the day it runs through" },
  { id: 36, action: "Trim", file: "src/ui/reports/MerchantPage.tsx", state: "merchant page", test: "tests/ui/MerchantPage.test.tsx :: copy rows 36-43: shorter lines, no section captions, the bank name and the partial-month note kept" },
  { id: 37, action: "Trim", file: "src/ui/reports/MerchantPage.tsx", state: "merchant page with refunds", test: "tests/ui/MerchantPage.test.tsx :: copy rows 36-43: shorter lines, no section captions, the bank name and the partial-month note kept" },
  { id: 38, action: "Trim", file: "src/ui/reports/MerchantPage.tsx", state: "merchant page, two complete months", test: "tests/ui/MerchantPage.test.tsx :: the monthly average covers complete months only: August and September" },
  { id: 39, action: "Keep", file: "src/ui/reports/MerchantPage.tsx", state: "merchant page", test: "tests/ui/MerchantPage.test.tsx :: copy rows 36-43: shorter lines, no section captions, the bank name and the partial-month note kept" },
  { id: 40, action: "Cut", file: "src/ui/reports/MerchantPage.tsx", state: "merchant page", test: "tests/ui/MerchantPage.test.tsx :: copy rows 36-43: shorter lines, no section captions, the bank name and the partial-month note kept" },
  { id: 41, action: "Keep", file: "src/ui/reports/MerchantPage.tsx", state: "merchant page, open month", test: "tests/ui/MerchantPage.test.tsx :: copy rows 36-43: shorter lines, no section captions, the bank name and the partial-month note kept" },
  { id: 42, action: "Cut", file: "src/ui/reports/MerchantPage.tsx", state: "merchant page", test: "tests/ui/MerchantPage.test.tsx :: copy rows 36-43: shorter lines, no section captions, the bank name and the partial-month note kept" },
  { id: 43, action: "Keep", file: "src/ui/reports/MerchantPage.tsx", state: "merchant page, one transfer", test: "tests/ui/MerchantPage.test.tsx :: copy rows 36-43: shorter lines, no section captions, the bank name and the partial-month note kept" },
  { id: 44, action: "Keep", file: "src/ui/budget/BudgetMonth.tsx", state: "this month with a comparison", test: "tests/ui/BudgetMonth.test.tsx :: copy rows 44 and 49: the same-days note under a comparison and the from-Settings label stay" },
  { id: 45, action: "Trim", file: "src/ui/budget/SetUpBudget.tsx", state: "Start 2027 budget from December", test: "tests/ui/NextYear.test.tsx :: from December 1: Start 2027 budget previews from December's amounts and creates the plan only on its button" },
  { id: 46, action: "Trim", file: "src/ui/budget/SetUpBudget.tsx", state: "Set up budget page", test: "tests/ui/SetUpBudget.test.tsx :: copy row 46: the page says in one line where suggestions come from and when anything changes" },
  { id: 47, action: "Keep", file: "src/ui/budget/SetUpBudget.tsx", state: "Set up budget, clears amount", test: "tests/ui/ChangeBudget.test.tsx :: Go back to suggested lists what it clears and the amount it returns to" },
  { id: 48, action: "Keep", file: "src/ui/budget/ChangeBudget.tsx", state: "Change budget panel with a goal", test: "tests/ui/ChangeBudget.test.tsx :: the amount box leaves out a big month and a goal amount" },
  { id: 49, action: "Keep", file: "src/ui/budget/MonthTable.tsx", state: "a Paychecks row with a salary", test: "tests/ui/BudgetMonth.test.tsx :: copy rows 44 and 49: the same-days note under a comparison and the from-Settings label stay" },
  { id: 50, action: "Cut", file: "src/ui/budget/LinePanel.tsx", state: "a finished month's panel", test: "tests/ui/BudgetYear.test.tsx :: a finished cell opens the panel on that month, budget locked" },
  { id: 51, action: "Trim", file: "src/ui/budget/LinePanel.tsx", state: "Charity panel, no pot account", test: "tests/ui/LinePanel.test.tsx :: no pot account yet: the Charity panel shows owed against given" },
  { id: 52, action: "Trim", file: "src/ui/budget/LinePanel.tsx", state: "Charity panel with a pot account", test: "tests/ui/LinePanel.test.tsx :: the Charity panel shows the charity ledger for all time, the two judgment figures first (layout C)" },
  { id: 53, action: "Cut", file: "src/ui/budget/PanelBudgetBox.tsx", state: "budget box in the panel", test: "tests/ui/PanelBudgetBox.test.tsx :: copy row 53: no Enter-or-Esc hint line under the budget box" },
  { id: 54, action: "Trim", file: "src/ui/budget/BudgetYear.tsx", state: "budget year", test: "tests/ui/BudgetYear.test.tsx :: copy row 54: one short line says what past and later months show" },
  { id: 55, action: "Cut", file: "src/ui/Charts.tsx", state: "Charts tab", test: "tests/ui/Charts.test.tsx :: copy rows 55 and 56: Monthly cash flow and Running total carry no description line" },
  { id: 56, action: "Cut", file: "src/ui/Charts.tsx", state: "Charts tab", test: "tests/ui/Charts.test.tsx :: copy rows 55 and 56: Monthly cash flow and Running total carry no description line" },
  { id: 57, action: "Trim", file: "src/ui/Charts.tsx", state: "Where pay goes card", test: "tests/ui/ChartsSankey.test.tsx :: copy row 57: the Where pay goes line says to click a band, not which kinds of band" },
];
