// @vitest-environment jsdom
// tests/ui/PagesLayoutSettings.test.tsx -- Settings, Pages and layout. The page layout store is real;
// only fetch is stubbed, so what is checked is what the screen sends to the server.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PagesLayoutSettings from "../../src/ui/PagesLayoutSettings";
import { configurePageLayoutStore } from "../../src/ui/lib/page-layout-store";

let puts: unknown[] = [];
let failPut = false;
let saved: unknown = { hidden: [], order: {} };

beforeEach(() => {
  puts = [];
  failPut = false;
  saved = { hidden: [], order: {} };
  configurePageLayoutStore();
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      if (failPut) return new Response("{}", { status: 500 });
      const body = JSON.parse(String(init.body));
      puts.push(body);
      saved = body;
      return new Response(JSON.stringify(body), { status: 200 });
    }
    return new Response(JSON.stringify(saved), { status: 200 });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  configurePageLayoutStore();
});

const sw = (name: string) => screen.getByRole("switch", { name: `Show ${name}` });

test("switching Goals off saves it as hidden", async () => {
  render(<PagesLayoutSettings />);
  await userEvent.setup().click(sw("Goals"));
  await waitFor(() => expect(puts).toEqual([{ hidden: ["goals"], order: {} }]));
});

test("Move down on Accounts saves the new order for Record", async () => {
  render(<PagesLayoutSettings />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Move Accounts down" }));
  await waitFor(() => expect(puts).toEqual([{ hidden: [], order: { record: ["transactions", "accounts", "reports"] } }]));
});

test("Dashboard, Settings and Help cannot be switched off", () => {
  render(<PagesLayoutSettings />);
  for (const name of ["Dashboard", "Settings", "Help"]) {
    expect(sw(name).hasAttribute("disabled") || sw(name).getAttribute("aria-disabled") === "true").toBe(true);
  }
  expect(screen.getAllByText("Always shown")).toHaveLength(3);
  expect(screen.queryByRole("button", { name: "Move Dashboard down" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Move Settings up" })).toBeNull();
});

test("Notes has a switch and no move buttons", () => {
  render(<PagesLayoutSettings />);
  expect(sw("Notes")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Move Notes down" })).toBeNull();
});

test("What if hides like any other page", async () => {
  render(<PagesLayoutSettings />);
  const s = sw("What if");
  expect(s.hasAttribute("disabled")).toBe(false);
  await userEvent.setup().click(s);
  await waitFor(() => expect(puts).toEqual([{ hidden: ["whatif"], order: {} }]));
});

test("Put everything back asks first, then resets layout while preserving extras", async () => {
  saved = { hidden: ["goals", "whatif", "reports"], order: { plan: ["goals"] } };
  const user = userEvent.setup();
  render(<PagesLayoutSettings />);
  await waitFor(() => expect(sw("Goals").getAttribute("aria-checked")).toBe("false"));
  await user.click(screen.getByRole("button", { name: "Put everything back" }));
  expect(puts).toEqual([]);
  expect(await screen.findByText("Restore page order and show hidden pages? All seven feature choices stay as they are.")).toBeTruthy();
  const buttons = screen.getAllByRole("button", { name: "Put everything back" });
  await user.click(buttons[buttons.length - 1]);
  await waitFor(() => expect(puts).toEqual([{ hidden: ["goals", "whatif"], order: {} }]));
});

test("a failed save says so and leaves the switch where it was", async () => {
  failPut = true;
  render(<PagesLayoutSettings />);
  await userEvent.setup().click(sw("Goals"));
  // Announced to a screen reader, not only drawn.
  expect((await screen.findByRole("alert")).textContent).toBe("Could not save. Try again.");
  expect(sw("Goals").getAttribute("aria-checked")).toBe("true");
});

test("the last list has no heading of its own", () => {
  render(<PagesLayoutSettings />);
  expect(screen.queryByText("Everything else")).toBeNull();
  expect(screen.getByRole("list", { name: "Other pages" })).toBeTruthy();
});

test("a link to the Dashboard says where cards are chosen", () => {
  render(<PagesLayoutSettings />);
  expect(screen.getByText(/Dashboard cards are chosen on the Dashboard/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Open the Dashboard" }).getAttribute("href")).toBe("#/dashboard");
});

test("opening Pages and layout marks that first step", async () => {
  const posted: string[] = [];
  const inner = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
  vi.stubGlobal("fetch", vi.fn(async (u: string, i?: RequestInit) => {
    if (i?.method === "POST") {
      posted.push(String(u));
      return new Response(null, { status: 204 });
    }
    return inner(u, i);
  }));
  render(<PagesLayoutSettings />);
  await waitFor(() => expect(posted).toEqual(["/api/first-steps/layout-opened"]));
});

test("a move made while another window has saved a different move keeps both", async () => {
  render(<PagesLayoutSettings />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  // Another window puts Reports first in Record; this screen still shows the standard order.
  saved = { hidden: [], order: { record: ["reports", "accounts", "transactions"] } };
  await userEvent.setup().click(screen.getByRole("button", { name: "Move Accounts down" }));
  await waitFor(() => expect(puts).toEqual([{ hidden: [], order: { record: ["reports", "transactions", "accounts"] } }]));
});
