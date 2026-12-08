// skl what-if check, skl forecast and skl runway: the real CLI in a child process, against a real
// server on the invented household of tests/server/answers-fixture.ts (with --port). The text
// must carry the route's own figures; the screens' agreement with the route is proven in
// tests/server/*-screen-match.test.tsx.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { execFile } from "node:child_process";
import { startAnswersFixture, type AnswersFixture } from "../server/answers-fixture";
import { formatCents, formatWholeDollars } from "../../src/domain/money";
import { formatMonthShort, formatPeriodLabel } from "../../src/domain/period";

let fx: AnswersFixture;
let port: string;
beforeAll(async () => {
  fx = await startAnswersFixture("skl-answers-cli-");
  port = new URL(fx.origin).port;
});
afterAll(() => fx.close());

/** Runs the CLI without blocking this worker's event loop, where the server lives. */
const run = (...args: string[]) =>
  new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
    const env = { ...process.env, SKALLARY_SAMPLE: "" };
    execFile(process.execPath, ["--import", "tsx", "cli/finance.ts", ...args, "--port", port], { encoding: "utf8", env }, (err, stdout, stderr) => {
      done({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
const route = async (path: string) => (await fetch(fx.origin + "/api" + path)).json() as Promise<any>;

describe("skl what-if check", () => {
  test("prints the verdict, the salary needed, the steps, the rows with their switches and the runway", async () => {
    const r = await route("/what-if-check?name=Rent%20up%20%24200");
    const { code, stdout, stderr } = await run("what-if", "check", "rent up $200");
    expect(stderr).toBe("");
    expect(code).toBe(0);
    const lines = stdout.trimEnd().split(/\r?\n/);
    expect(lines[0]).toBe(`What-if "Rent up $200" (budget year: ${r.budgetYear.name}). Checking it changes nothing and does not turn it on.`);
    expect(lines[1]).toBe(r.verdict.text);
    expect(lines).toContain(`To live: ${formatWholeDollars(r.salaryNeeded.toLiveCents)} a year, leaving ${formatWholeDollars(r.salaryNeeded.takeHomeToLiveCents)} a year take-home.`);
    expect(lines).toContain(`To live and hit goals: ${formatWholeDollars(r.salaryNeeded.toLiveAndHitGoalsCents)} a year, leaving ${formatWholeDollars(r.salaryNeeded.takeHomeToLiveAndHitGoalsCents)} a year take-home.`);
    for (const step of r.ladder) expect(stdout).toContain(`Salary needed ${formatWholeDollars(step.salaryAfterCents)} a year`);
    expect(lines).toContain("1. On   Rent, $2,800.00 a month");
    expect(lines).toContain("2. Off  Gym, $60.00 a month");
    expect(lines).toContain("3. On   Saving for House, $400.00 a month");
    const runway = r.runway.crossZeroPeriod === null ? `lasts past ${r.horizonMonths} months.` : `${r.runway.runwayMonths} months, until ${formatMonthShort(r.runway.crossZeroPeriod)}.`;
    expect(lines.at(-1)).toBe(`Runway with this what-if: ${runway}`);
  });

  test("--json prints the route's answer", async () => {
    const { stdout } = await run("what-if", "check", "Rent up $200", "--json");
    expect(JSON.parse(stdout)).toEqual(await route("/what-if-check?name=Rent%20up%20%24200"));
  });

  test("an unknown name is refused with the closest names, and no name is refused", async () => {
    const unknown = await run("what-if", "check", "Rent up");
    expect(unknown.code).toBe(1);
    expect(unknown.stderr.trim()).toBe('No what-if named "Rent up". The closest: Rent up $200, Penthouse, Big raise.');
    const none = await run("what-if", "check");
    expect(none.code).toBe(1);
    expect(none.stderr).toContain("Name the what-if to check");
  });
});

describe("skl forecast and skl runway", () => {
  test("forecast prints the Forecast screen's 24 months: money in, money out, net and Drawable", async () => {
    const r = await route("/forecast");
    const { code, stdout } = await run("forecast");
    expect(code).toBe(0);
    const lines = stdout.trimEnd().split(/\r?\n/);
    expect(lines[0]).toMatch(/^The Forecast screen's 24 months from \w+ \d{4}, with no what-if on\.$/);
    expect(lines[1]).toBe(`Drawable today: ${formatCents(r.drawableCents)}.`);
    const table = lines.slice(lines.indexOf("") + 2);
    expect(table).toHaveLength(24);
    table.forEach((line, i) => {
      const m = r.months[i];
      expect(line.split(/\s{2,}/)).toEqual([formatMonthShort(m.period), formatCents(m.incomeCents), formatCents(m.costCents), formatCents(m.netCents), formatCents(m.drawableCents)]);
    });
  });

  test("runway prints the runway and Drawable month by month; --what-if counts one", async () => {
    const r = await route("/forecast?whatIf=Big%20raise");
    const { code, stdout } = await run("runway", "--what-if", "big raise");
    expect(code).toBe(0);
    const lines = stdout.trimEnd().split(/\r?\n/);
    expect(lines[0]).toContain('with the what-if "Big raise" counted as if it were on');
    expect(lines.some((l) => l.startsWith("Runway: "))).toBe(true);
    const table = lines.slice(lines.indexOf("") + 2);
    expect(table.map((l) => l.split(/\s{2,}/))).toEqual(r.months.map((m: any) => [formatMonthShort(m.period), formatCents(m.drawableCents)]));
  });

  test("--json prints the route's answer", async () => {
    const { stdout } = await run("forecast", "--json");
    expect(JSON.parse(stdout)).toEqual(await route("/forecast"));
  });

  test("an old budget id or an unknown what-if is refused in plain words", async () => {
    const old = await run("forecast", "plan-2026");
    expect(old.code).toBe(1);
    expect(old.stderr).toContain("takes no budget id");
    const unknown = await run("runway", "--what-if", "Rent up");
    expect(unknown.stderr.trim()).toBe('No what-if named "Rent up". The closest: Rent up $200, Penthouse, Big raise.');
  });
});

describe("skl forecast and skl runway with an empty budget", () => {
  // Last in the file: it empties the invented household's budget, as the Forecast screen's own
  // empty-budget test does, so nothing after it may rely on costs.
  beforeAll(async () => {
    const { openRepo } = await import("../../server/db/openDb.js");
    const repo = openRepo();
    for (const plan of repo.listPlans()) {
      for (const line of new Set(repo.getBudgetLines(plan.id).map((l) => l.planningCategory))) repo.setLineEveryMonth(plan.id, line, 0);
    }
    for (const plan of repo.listPlans()) {
      const extras = await (await fetch(`${fx.origin}/api/plans/${plan.id}/budget-extras`)).json() as { bigMonths: { id: string }[] };
      for (const b of extras.bigMonths) await fetch(`${fx.origin}/api/big-months/${b.id}`, { method: "DELETE" });
    }
  });

  test("both say the budget is empty and point to Set up budget, not cash-flow positive", async () => {
    for (const verb of ["forecast", "runway"]) {
      const { code, stdout } = await run(verb);
      expect(code).toBe(0);
      expect(stdout).not.toContain("cash-flow positive");
      expect(stdout).toContain("Runway: no budget yet. Your budget is empty, so nothing is planned to go out and there is no runway to work out yet. Open the Budget screen and choose Set up budget.");
      expect(stdout).not.toContain("If no money came in");
    }
  });

  test("--json keeps every existing field and adds budgetEmpty", async () => {
    const r = await route("/forecast");
    expect(r.budgetEmpty).toBe(true);
    expect(r.emptyBudgetPot).toBeNull();
    expect(JSON.parse((await run("forecast", "--json")).stdout)).toEqual(r);
  });

  test("with a charity pot still putting money aside, both name it instead of saying nothing goes out", async () => {
    // Last: it saves a set-amount pot from next month.
    const { setCharityPotStored } = await import("../../server/services/settingsService.js");
    const r0 = await route("/forecast");
    setCharityPotStored({ on: true, name: "Giving", kind: "monthly", fixedCents: 47_300, fixedFrom: r0.months[0].period, counts: { me: true, partner: false, joint: true } });
    const r = await route("/forecast");
    expect(r.emptyBudgetPot).toEqual({ name: "Giving", cents: 47_300, fromPeriod: r.months[0].period });
    expect(r.months[0].costCents).toBe(47_300);
    const words = r.runway.crossZeroPeriod === null
      ? "There is no runway to work out until the rest of your spending is budgeted."
      : `Counting only that, Drawable crosses zero in ${formatPeriodLabel(r.runway.crossZeroPeriod)}.`;
    for (const verb of ["forecast", "runway"]) {
      const { code, stdout } = await run(verb);
      expect(code).toBe(0);
      expect(stdout).toContain(`Runway: no budget yet. Your budget is empty, so the only money planned to go out is the $473.00 a month Giving puts aside. ${words} Open the Budget screen and choose Set up budget.`);
      expect(stdout).not.toContain("nothing is planned to go out");
      expect(stdout).not.toContain("If no money came in");
    }
  });
});
