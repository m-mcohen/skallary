// @vitest-environment jsdom
// tests/ui/HistorySettings.test.tsx -- Settings, History: lines by day, the two filters, older lines, and
// what shows while reading, when there is nothing and when reading fails. The server is a stub; values invented.
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import HistorySettings from "../../src/ui/HistorySettings";
import type { HistoryLine, Who } from "../../src/domain/history";

const NOW = new Date(2026, 11, 31, 18, 0);
const at = (day: number, hour = 16, minute = 10) => new Date(2026, 11, day, hour, minute).toISOString();
const line = (id: number, more: Partial<HistoryLine> = {}): HistoryLine => ({
  id, at: at(31), who: "me", kind: "goal", verb: "added", thingId: String(id), thingName: null,
  said: `Added goal ${id}`, oldValue: null, newValue: null, ...more,
});
interface Answer { lines: HistoryLine[]; more: boolean; people: Who[]; household: { youName: string; partnerName: string | null } | null; missedAt: string | null }
const answer = (lines: HistoryLine[], more: Partial<Answer> = {}): Answer =>
  ({ lines, more: false, people: ["me", "partner"], household: { youName: "Alex", partnerName: "Sam" }, missedAt: null, ...more });

let asked: URLSearchParams[];
let serve: (q: URLSearchParams) => Answer | Promise<Answer> | "fail";

beforeAll(() => {
  class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
  // @ts-expect-error jsdom polyfill
  global.ResizeObserver = ResizeObserverStub;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  asked = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = new URL(url, "http://x");
    if (u.pathname !== "/api/history") return new Response(null, { status: 404 });
    asked.push(u.searchParams);
    const out = serve(u.searchParams);
    return out === "fail" ? new Response("{}", { status: 500 }) : Response.json(await out);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const items = () => screen.queryAllByRole("listitem").map((li) => li.textContent);
const choose = async (user: ReturnType<typeof userEvent.setup>, filter: string, option: string) => {
  await user.click(screen.getByRole("combobox", { name: filter }));
  await user.click(await screen.findByRole("option", { name: option }));
};
const focusAgain = async (afterMs = 2000) => {
  vi.setSystemTime(new Date(Date.now() + afterMs));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
};

test("lines are grouped under day headings, each with its time, person and sentence", async () => {
  serve = () => answer([
    line(3, { kind: "budget", verb: "changed", said: "Changed the Groceries budget", oldValue: "$600", newValue: "$650" }),
    line(2, { at: at(30, 9, 5), who: "partner", said: "Added goal Trip" }),
    line(1, { at: at(2, 0, 0), who: "auto", said: "Synced the banks" }),
  ]);
  render(<HistorySettings />);
  await screen.findByRole("heading", { name: "Today" });
  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Today", "Yesterday", "Dec 2"]);
  const today = within(screen.getByRole("list", { name: "Today" })).getByRole("listitem");
  expect(within(today).getByText("4:10 PM")).toBeVisible();
  expect(within(today).getByText("Alex")).toBeVisible();
  expect(within(today).getByText("Changed the Groceries budget: $600 to $650")).toBeVisible();
  expect(within(screen.getByRole("list", { name: "Yesterday" })).getByRole("listitem").textContent).toContain("9:05 AMSam");
  expect(within(screen.getByRole("list", { name: "Dec 2" })).getByRole("listitem").textContent).toContain("12:00 AMAutomatic");
  expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
  expect(screen.queryByText(/could not be recorded/)).toBeNull();
});

test("the person choices are Everyone and those with lines; me and app are one", async () => {
  const user = userEvent.setup();
  serve = () => answer([line(1)], { people: ["app", "auto", "me", "partner"] });
  render(<HistorySettings />);
  await screen.findByRole("heading", { name: "Today" });
  await user.click(screen.getByRole("combobox", { name: "Person" }));
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Everyone", "Alex", "Sam", "Automatic"]);
  await user.click(screen.getByRole("option", { name: "Sam" }));
  await waitFor(() => expect(asked.at(-1)!.get("who")).toBe("partner"));
  await choose(user, "Person", "Alex");
  await waitFor(() => expect(asked.at(-1)!.get("who")).toBe("me,app"));
  await choose(user, "Person", "Everyone");
  await waitFor(() => expect(asked.at(-1)!.get("who")).toBeNull());
});

test("the about choices are Everything and the eight kinds", async () => {
  const user = userEvent.setup();
  serve = () => answer([line(1)]);
  render(<HistorySettings />);
  await screen.findByRole("heading", { name: "Today" });
  await user.click(screen.getByRole("combobox", { name: "About" }));
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(
    ["Everything", "Budget", "Transactions", "What-ifs", "Goals", "Wish List", "Recurring", "Accounts and banks", "Settings"]);
  await user.click(screen.getByRole("option", { name: "Wish List" }));
  await waitFor(() => expect(asked.at(-1)!.get("kind")).toBe("wish"));
});

test("Show older adds the next lines below, and goes away when there are none", async () => {
  const user = userEvent.setup();
  serve = (q) => q.get("before") === "5" ? answer([line(4)]) : answer([line(6), line(5)], { more: true });
  render(<HistorySettings />);
  await user.click(await screen.findByRole("button", { name: "Show older" }));
  await waitFor(() => expect(items()).toHaveLength(3));
  expect(items().at(-1)).toContain("Added goal 4");
  expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
});

test("a failed Show older keeps the lines and says so", async () => {
  const user = userEvent.setup();
  serve = (q) => q.get("before") ? "fail" : answer([line(6), line(5)], { more: true });
  render(<HistorySettings />);
  await user.click(await screen.findByRole("button", { name: "Show older" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("History could not be read. Try again.");
  expect(items()).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Show older" })).toBeVisible();
});

test("on focus it reads as many pages as are shown, then replaces them all", async () => {
  const user = userEvent.setup();
  serve = (q) => q.get("before") === "5" ? answer([line(4)]) : answer([line(6), line(5)], { more: true });
  render(<HistorySettings />);
  await user.click(await screen.findByRole("button", { name: "Show older" }));
  await waitFor(() => expect(items()).toHaveLength(3));
  // Line 6 was joined with a later change and now has the id 7.
  let release!: () => void;
  serve = (q) => q.get("before") === "5"
    ? new Promise<Answer>((done) => { release = () => done(answer([line(4)])); })
    : answer([line(7, { said: "Added goal 6" }), line(5)], { more: true });
  await focusAgain();
  await waitFor(() => expect(asked).toHaveLength(4));
  expect(items().join()).toContain("Added goal 4"); // still the old lines while the second page is read
  expect(items()).toHaveLength(3);
  await act(async () => release());
  await waitFor(() => expect(items()).toHaveLength(3));
  expect(items().filter((t) => t!.includes("Added goal 6"))).toHaveLength(1);
});

test("a failed read on focus keeps what is shown", async () => {
  serve = () => answer([line(1)]);
  render(<HistorySettings />);
  await screen.findByRole("heading", { name: "Today" });
  serve = () => "fail";
  await focusAgain();
  await waitFor(() => expect(asked).toHaveLength(2));
  expect(items()).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a name changed elsewhere shows on the next read", async () => {
  serve = () => answer([line(1)]);
  render(<HistorySettings />);
  await screen.findByText("Alex");
  serve = () => answer([line(1)], { household: { youName: "Alexis", partnerName: "Sam" } });
  await focusAgain();
  expect(await screen.findByText("Alexis")).toBeVisible();
});

test("a slow answer to an earlier filter never replaces a later one", async () => {
  const user = userEvent.setup();
  let release!: () => void;
  serve = (q) => q.get("kind") === "budget"
    ? new Promise<Answer>((done) => { release = () => done(answer([line(1, { said: "Stale budget line" })])); })
    : answer([line(2, { said: q.get("kind") === "goal" ? "Goal line" : "Any line" })]);
  render(<HistorySettings />);
  await screen.findByText("Any line");
  await choose(user, "About", "Budget");
  await choose(user, "About", "Goals");
  await screen.findByText("Goal line");
  await act(async () => release());
  await act(() => new Promise((r) => setTimeout(r, 20)));
  expect(screen.getByText("Goal line")).toBeVisible();
  expect(screen.queryByText("Stale budget line")).toBeNull();
});

test("while reading for the first time it shows a skeleton, not an empty history", async () => {
  serve = () => new Promise<Answer>(() => {});
  render(<HistorySettings />);
  expect(screen.getByRole("status", { name: "Reading the history" })).toBeVisible();
  expect(screen.queryByText(/Nothing yet/)).toBeNull();
  expect(screen.queryByText("No changes match.")).toBeNull();
});

test("with no lines at all it says so", async () => {
  serve = () => answer([], { people: [] });
  render(<HistorySettings />);
  expect(await screen.findByText("Nothing yet. Changes show here from now on.")).toBeVisible();
  expect(screen.queryByText("No changes match.")).toBeNull();
});

test("a filter that finds none says so and keeps the filters; the missed notice stays", async () => {
  const user = userEvent.setup();
  serve = (q) => answer(q.get("kind") ? [] : [line(1)], { missedAt: at(31) });
  render(<HistorySettings />);
  const notice = "Some changes could not be recorded. The last one was Dec 31 at 4:10 PM.";
  expect(await screen.findByText(notice)).toBeVisible();
  await choose(user, "About", "Budget");
  expect(await screen.findByText("No changes match.")).toBeVisible();
  expect(screen.getByRole("combobox", { name: "About" })).toBeVisible();
  expect(screen.getByRole("combobox", { name: "Person" })).toBeVisible();
  expect(screen.getByText(notice)).toBeVisible();
  expect(screen.queryByText(/Nothing yet/)).toBeNull();
});

test("when the first read fails it says so, and a read on focus recovers", async () => {
  serve = () => "fail";
  render(<HistorySettings />);
  expect(await screen.findByRole("alert")).toHaveTextContent("History could not be read. Try again.");
  expect(screen.queryByText(/Nothing yet/)).toBeNull();
  expect(screen.queryByRole("status", { name: "Reading the history" })).toBeNull();
  serve = () => answer([line(1)]);
  await focusAgain();
  await screen.findByRole("heading", { name: "Today" });
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a read on focus does not cancel a Show older still being read", async () => {
  const user = userEvent.setup();
  let release!: () => void;
  serve = (q) => q.get("before")
    ? new Promise<Answer>((done) => { release = () => done(answer([line(4)])); })
    : answer([line(5)], { more: true });
  render(<HistorySettings />);
  await user.click(await screen.findByRole("button", { name: "Show older" }));
  await focusAgain();
  expect(asked).toHaveLength(2);
  await act(async () => release());
  await waitFor(() => expect(items()).toHaveLength(2));
});
