// @vitest-environment jsdom
// The sidebar on a phone: a panel over the page that has to get out of the way again.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import AppSidebar from "../../src/ui/shell/AppSidebar";

const realMatchMedia = window.matchMedia;
const realWidth = window.innerWidth;

/** A screen this wide; `short` is a phone on its side: under 500px tall and worked by touch. */
function screenOf(width: number, short: boolean) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  window.matchMedia = ((q: string) => ({
    matches: q.includes("max-height") ? short : width < 768, media: q, addEventListener() {}, removeEventListener() {},
  })) as never;
}

// replaceState, not location.hash: that would fire a late hashchange into the test.
beforeEach(() => { window.history.replaceState(null, "", "#/dashboard"); });
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: realWidth });
  window.history.replaceState(null, "", "#/");
});

const panel = () => document.querySelector<HTMLElement>("[data-mobile=true]");

async function openMenu() {
  render(
    <SidebarProvider>
      <SidebarTrigger />
      <AppSidebar activeSection="dashboard" />
    </SidebarProvider>
  );
  fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
  await waitFor(() => expect(panel()).not.toBeNull());
  return panel()!;
}
const closed = () => waitFor(() => expect(panel()).toBeNull());

const swipe = (el: HTMLElement, from: [number, number], to: [number, number]) => {
  fireEvent.touchStart(el, { touches: [{ clientX: from[0], clientY: from[1] }] });
  fireEvent.touchEnd(el, { touches: [], changedTouches: [{ clientX: to[0], clientY: to[1] }] });
};

test("choosing a page closes the menu and opens the page", async () => {
  screenOf(360, false);
  await openMenu();
  // Stops the hash listener from closing it, so this is the press itself.
  const swallow = (e: Event) => e.stopImmediatePropagation();
  window.addEventListener("hashchange", swallow, true);
  try {
    fireEvent.click(screen.getByRole("link", { name: "Reports" }));
    await closed();
    expect(window.location.hash).toBe("#/reports");
    // Let the late hashchange arrive while it is still swallowed.
    await new Promise((r) => setTimeout(r, 20));
  } finally {
    window.removeEventListener("hashchange", swallow, true);
  }
});

test("choosing the page already open closes the menu too", async () => {
  screenOf(360, false);
  await openMenu();
  fireEvent.click(screen.getByRole("link", { name: "Dashboard" }));
  await closed();
});

test("going back closes the menu", async () => {
  screenOf(360, false);
  await openMenu();
  act(() => { window.dispatchEvent(new Event("hashchange")); });
  await closed();
});

test("the menu has its own close button", async () => {
  screenOf(360, false);
  await openMenu();
  fireEvent.click(screen.getByRole("button", { name: "Close menu" }));
  await closed();
});

test("a swipe toward the edge closes the menu", async () => {
  screenOf(360, false);
  swipe(await openMenu(), [240, 400], [100, 410]);
  await closed();
});

test("scrolling the list, or a swipe the other way, leaves it open", async () => {
  screenOf(360, false);
  const menu = await openMenu();
  swipe(menu, [200, 500], [140, 300]);
  swipe(menu, [100, 400], [240, 400]);
  await act(() => new Promise((r) => setTimeout(r, 50)));
  expect(panel()).not.toBeNull();
});

test("a phone on its side gets the same menu, and a computer window that wide keeps its sidebar", async () => {
  screenOf(780, true);
  await openMenu();
  cleanup();
  screenOf(780, false);
  render(<SidebarProvider><AppSidebar activeSection="dashboard" /></SidebarProvider>);
  expect(panel()).toBeNull();
  expect(document.querySelector("[data-slot=sidebar-container]")).not.toBeNull();
});
