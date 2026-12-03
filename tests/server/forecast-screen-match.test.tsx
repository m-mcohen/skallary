// @vitest-environment jsdom
// GET /api/forecast (skl forecast, skl runway) agrees with the Forecast screen month by month.
// The real screen renders against a running server with its own data layer, given what the app
// shell gives it (the plan, Settings, Salary, the goals, and the what-if that is on), and the
// Drawable it charts for each month must equal the route's, with no what-if and with one on.
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { startAnswersFixture, type AnswersFixture } from "./answers-fixture";
import { getSalarySettingsUI, listGoalsUI, listScenariosUI, listWhatIfsUI, loadDb } from "../../src/ui/lib/db";
import { applyWhatIfs } from "../../src/domain/what-if";
import { formatCents } from "../../src/domain/money";

vi.mock("../../src/ui/charts/ChartBase", async () => (await import("../ui/charts/mock-chart-base")).default);
const { mockChartBase } = await import("../ui/charts/mock-chart-base");
const RunwayOverview = (await import("../../src/ui/RunwayOverview")).default;

let fx: AnswersFixture;
const realFetch = globalThis.fetch;
type Report = { drawableCents: number; months: { period: string; incomeCents: number; costCents: number; netCents: number; drawableCents: number }[]; runway: { runwayMonths: number | null; crossZeroPeriod: string | null }; noIncomeRunwayMonths: number | null; avgMonthlyNetCents: number | null; whatIf: { name: string } | null };

beforeAll(async () => {
  fx = await startAnswersFixture("skl-forecast-screen-");
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => realFetch(url.startsWith("/") ? fx.origin + url : url, init));
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await fx.close();
});

async function screenFigures(whatIfName: string | null) {
  cleanup();
  const charts = mockChartBase();
  charts.reset();
  const db = await loadDb();
  // What the app shell passes the screen (usePlanState): Settings, Salary, the goals, and the
  // what-if picked in the top bar composed over today's budget.
  const [salary, goals, rows, whatIfs] = await Promise.all([getSalarySettingsUI(db), listGoalsUI(db), listScenariosUI(db, fx.planId), listWhatIfsUI(db, fx.planId)]);
  const row = whatIfName ? rows.find((r) => r.name === whatIfName)! : null;
  const whatIf = row ? whatIfs.find((w) => w.scenarioId === row.id)! : null;
  const scenario = row ? applyWhatIfs([row], whatIfs, [], salary, fx.today.slice(0, 7), goals)[0] : null;
  render(<RunwayOverview planId={fx.planId} asOfDate={fx.today} salaryAssumptions={salary} goals={goals} whatIf={whatIf} scenario={scenario} />);
  await waitFor(() => expect(screen.getByTestId("forecast-safety")).toBeTruthy());
  const series = charts.last("Drawable over time").series[0].points.map((p) => ({ period: p.x, cents: p.cents }));
  return { series, text: document.body.textContent ?? "" };
}

const report = async (query = "") => (await (await realFetch(`${fx.origin}/api/forecast${query}`)).json()) as Report;

describe("the route matches the Forecast screen", () => {
  test("with no what-if on, every month's Drawable, the tiles and the safety line", async () => {
    const r = await report();
    const s = await screenFigures(null);
    expect(r.months).toHaveLength(24);
    expect(r.months.map((m) => ({ period: m.period, cents: m.drawableCents }))).toEqual(s.series);
    expect(s.text).toContain(formatCents(r.drawableCents));
    expect(s.text).toContain(formatCents(r.avgMonthlyNetCents!));
    expect(s.text).toContain(r.noIncomeRunwayMonths === null ? "it would last more than 24 months" : `it would last ${r.noIncomeRunwayMonths} month`);
    // The rules that matter: next year's budget, the March change and the June big month.
    const year = Number(fx.today.slice(0, 4)) + 1;
    const cost = (m: string) => r.months.find((x) => x.period === m)?.costCents;
    expect(cost(`${year}-02`)).toBe(260_000 + 85_000);
    expect(cost(`${year}-03`)).toBe(260_000 + 90_000);
    expect(cost(`${year}-06`)! - cost(`${year}-05`)!).toBe(50_000);
  });

  test("with a what-if on, as picking it in the top bar does", async () => {
    const plain = await report();
    const r = await report("?whatIf=big%20raise");
    expect(r.whatIf?.name).toBe("Big raise");
    const s = await screenFigures("Big raise");
    expect(r.months.map((m) => ({ period: m.period, cents: m.drawableCents }))).toEqual(s.series);
    // The raise starts in its second month, so money in moves from then on.
    expect(r.months[0].incomeCents).toBe(plain.months[0].incomeCents);
    expect(r.months[2].incomeCents).toBeGreaterThan(plain.months[2].incomeCents);
  });

  test("an unknown what-if is refused with the closest names", async () => {
    const res = await realFetch(`${fx.origin}/api/forecast?whatIf=Rent%20up`);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe('No what-if named "Rent up". The closest: Rent up $200, Penthouse, Big raise.');
  });
});
