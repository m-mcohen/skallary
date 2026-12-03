// @vitest-environment jsdom
// tests/ui/FirstStepsCard.test.tsx -- the First steps card on the Dashboard. The store is real; only
// fetch is stubbed, so what is checked is what the screen reads and sends.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import FirstStepsCard from "../../src/ui/dashboard/FirstStepsCard";
import { configureFirstStepsStore } from "../../src/ui/lib/first-steps-store";
import type { FirstStepsView } from "../../src/domain/first-steps";

const step = (id: string, label: string, href: string, done: boolean) => ({ id, label, href, done });
const view = (done: number): FirstStepsView => ({
  show: true,
  enabled: true,
  dismissed: false,
  doneCount: done,
  steps: [
    step("accounts", "Link a bank or add an account", "#/settings/connection", done > 0),
    step("file", "File the transactions waiting for a category", "#/transactions/needs-category", done > 1),
    step("budget", "Set up your budget", "#/budget/month", false),
    step("goal", "Add a goal or a wish-list item", "#/goals/goals", false),
    step("layout", "Choose your pages and Dashboard cards", "#/settings/layout", false),
  ] as FirstStepsView["steps"],
});

let current: FirstStepsView | "fail";
let puts: unknown[];

beforeEach(() => {
  current = view(2);
  puts = [];
  configureFirstStepsStore();
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (current === "fail") throw new Error("not connected");
    if (init?.method === "PUT") {
      puts.push(JSON.parse(String(init.body)));
      current = { ...current, dismissed: true, show: false };
    }
    return new Response(JSON.stringify(current), { status: 200 });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("the card lists the steps, counts the done ones, and links each", async () => {
  render(<FirstStepsCard />);
  expect((await screen.findByText("2 of 5 done"))).toBeTruthy();
  expect(screen.getByRole("link", { name: "Set up your budget" }).getAttribute("href")).toBe("#/budget/month");
  // A done step is struck through and still a link.
  const done = screen.getByRole("link", { name: "Link a bank or add an account" });
  expect(done.className).toContain("line-through");
  expect(done.getAttribute("href")).toBe("#/settings/connection");
});

test("Hide this saves the dismissal and removes the card", async () => {
  render(<FirstStepsCard />);
  await userEvent.setup().click(await screen.findByRole("button", { name: "Hide this" }));
  await waitFor(() => expect(puts).toEqual([{ enabled: true, dismissed: true }]));
  await waitFor(() => expect(screen.queryByTestId("first-steps")).toBeNull());
  expect(screen.queryByText("You can bring this back under Settings, Guide.")).toBeNull();
});

test("the card says where to bring it back", async () => {
  render(<FirstStepsCard />);
  expect(await screen.findByText("You can bring this back under Settings, Guide.")).toBeTruthy();
});

test("nothing renders when show is false or the read fails", async () => {
  current = { ...view(2), show: false };
  const hidden = render(<FirstStepsCard />);
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  expect(hidden.container.textContent).toBe("");
  expect(screen.queryByTestId("first-steps")).toBeNull();
  hidden.unmount();
  configureFirstStepsStore();
  current = "fail";
  const failed = render(<FirstStepsCard />);
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  expect(failed.container.textContent).toBe("");
  expect(screen.queryByTestId("first-steps")).toBeNull();
});

test("the card rereads on window focus", async () => {
  render(<FirstStepsCard />);
  await screen.findByText("2 of 5 done");
  current = view(3);
  act(() => { window.dispatchEvent(new Event("focus")); });
  expect(await screen.findByText("3 of 5 done")).toBeTruthy();
});

test("the card's title is a heading, so heading navigation finds it", async () => {
  render(<FirstStepsCard />);
  expect(await screen.findByRole("heading", { name: "First steps", level: 2 })).toBeTruthy();
});

test("Hide this moves focus to where the Dashboard says and says the card was hidden", async () => {
  const target = document.createElement("button");
  document.body.appendChild(target);
  try {
    render(<FirstStepsCard onHidden={() => target.focus()} />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Hide this" }));
    expect(document.activeElement).toBe(target);
    await waitFor(() => expect(screen.queryByTestId("first-steps")).toBeNull());
    expect(screen.getByRole("status").textContent).toBe("First steps hidden. Settings, Guide brings the card back.");
  } finally {
    target.remove();
  }
});
