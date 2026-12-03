// @vitest-environment jsdom
// GET /api/what-if-check (skl what-if check) agrees with the What if screen: the real screen
// renders against a running server with its own data layer, and its verdict, ladder, list and
// runway line must say what the route says. Reading changes nothing.
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { startAnswersFixture, type AnswersFixture } from "./answers-fixture";
import WhatIfSection from "../../src/ui/what-if/WhatIfSection";
import { formatWholeDollars } from "../../src/domain/money";
import { formatMonthShort } from "../../src/domain/period";

let fx: AnswersFixture;
const realFetch = globalThis.fetch;
type Check = {
  whatIf: { name: string };
  verdict: { text: string; covered: boolean; salaryCents: number } | null;
  salaryNeeded: { toLiveCents: number; toLiveAndHitGoalsCents: number; takeHomeToLiveCents: number; takeHomeToLiveAndHitGoalsCents: number } | null;
  ladder: { label: string; salaryAfterCents: number }[];
  rows: { label: string; on: boolean; kind: string }[];
  runway: { runwayMonths: number | null; crossZeroPeriod: string | null };
};

beforeAll(async () => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver = RO;
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
  fx = await startAnswersFixture("skl-what-if-screen-");
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => realFetch(url.startsWith("/") ? fx.origin + url : url, init));
});
afterEach(() => cleanup());
afterAll(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await fx.close();
});

const check = async (name: string) => {
  const res = await realFetch(`${fx.origin}/api/what-if-check?name=${encodeURIComponent(name)}`);
  return { status: res.status, body: (await res.json()) as Check & { error?: string } };
};

test("the verdict, the ladder, the list and the runway line match the screen, in any case of the name", async () => {
  const before = await (await realFetch(`${fx.origin}/api/plans/${fx.planId}/what-ifs`)).text();
  const { status, body: r } = await check("rent UP $200");
  expect(status).toBe(200);
  expect(r.whatIf.name).toBe("Rent up $200");

  render(<WhatIfSection planId={fx.planId} />);
  const picker = (await screen.findByLabelText("What-if")) as HTMLSelectElement;
  await userEvent.setup().selectOptions(picker, "Rent up $200");
  const verdict = await screen.findByTestId("whatif-verdict");
  expect(verdict.textContent).toBe(r.verdict!.text);
  expect(r.verdict!.text).toMatch(/^Your current salary, \$90,000, /);

  // Salary needed, folded and then opened: each rung's salary, top to bottom.
  expect(screen.getByTestId("salary-needed-summary").textContent).toBe(
    `To live: ${formatWholeDollars(r.salaryNeeded!.toLiveCents)} a year. To live and hit goals: ${formatWholeDollars(r.salaryNeeded!.toLiveAndHitGoalsCents)} a year.`,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Salary you would need" }));
  expect(screen.getByTestId("salary-to-live").textContent).toContain(formatWholeDollars(r.salaryNeeded!.toLiveCents));
  expect(screen.getByTestId("salary-to-live-and-goals").textContent).toContain(formatWholeDollars(r.salaryNeeded!.toLiveAndHitGoalsCents));
  for (const more of screen.getAllByRole("button", { name: /^Show the salary each/ })) await userEvent.setup().click(more);
  const rungs = screen.queryAllByTestId("ladder-rung");
  expect(rungs.map((x) => within(x).getByTestId("rung-salary").textContent)).toEqual(r.ladder.map((x) => `${formatWholeDollars(x.salaryAfterCents)} a year`));
  expect(r.ladder.map((x) => x.label)).toContain("Saving for House");
  expect(r.salaryNeeded!.toLiveAndHitGoalsCents).toBe(r.ladder[r.ladder.length - 1].salaryAfterCents);

  // The list, in order, with its switches: the Gym row is off and stays off the ladder.
  const rows = screen.getAllByTestId("list-row");
  expect(rows.map((x) => ({ label: within(x).getByText(/./, { selector: "span.font-medium" }).textContent, on: x.getAttribute("data-on") === "true" }))).toEqual(r.rows.map((x) => ({ label: x.label, on: x.on })));
  expect(r.rows.find((x) => x.label === "Gym")?.on).toBe(false);
  expect(r.ladder.map((x) => x.label)).not.toContain("Gym");

  const runway = screen.getByTestId("whatif-runway").textContent;
  expect(runway).toBe(`Runway with this what-if: ${r.runway.crossZeroPeriod === null ? "lasts past 24 months." : `${r.runway.runwayMonths} month${r.runway.runwayMonths === 1 ? "" : "s"}, until ${formatMonthShort(r.runway.crossZeroPeriod)}.`}`);

  // Reading changed nothing.
  expect(await (await realFetch(`${fx.origin}/api/plans/${fx.planId}/what-ifs`)).text()).toBe(before);
});

test("a runway that ends inside 24 months matches the screen's runway line", async () => {
  const { body: r } = await check("Penthouse");
  expect(r.runway.crossZeroPeriod).not.toBeNull();
  render(<WhatIfSection planId={fx.planId} />);
  const picker = (await screen.findByLabelText("What-if")) as HTMLSelectElement;
  await userEvent.setup().selectOptions(picker, "Penthouse");
  const runway = await screen.findByTestId("whatif-runway");
  expect(runway.textContent).toBe(`Runway with this what-if: ${r.runway.runwayMonths} month${r.runway.runwayMonths === 1 ? "" : "s"}, until ${formatMonthShort(r.runway.crossZeroPeriod!)}.`);
});

test("an unknown name is refused with the closest names", async () => {
  const { status, body } = await check("Rent up");
  expect(status).toBe(404);
  expect(body.error).toBe('No what-if named "Rent up". The closest: Rent up $200, Penthouse, Big raise.');
});

test("a name is required", async () => {
  const res = await realFetch(`${fx.origin}/api/what-if-check`);
  expect(res.status).toBe(400);
  await waitFor(() => expect(res.ok).toBe(false));
});
