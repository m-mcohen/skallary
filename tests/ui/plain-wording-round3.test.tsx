// @vitest-environment jsdom
// tests/ui/plain-wording-round3.test.tsx -- plain words on three screens: the holidays step names the
// calendar file and where to get one, Salary with Tax estimate off says where to turn it on, and
// Mappings says what lifestyle groups are. The server is a stub; values invented.
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import HolidaysStep from "../../src/ui/holidays/HolidaysStep";
import MonthlyTakeHomeForm from "../../src/ui/setup/MonthlyTakeHomeForm";
import LifestyleGroupsCard from "../../src/ui/LifestyleGroupsCard";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function serve(answers: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const key = Object.keys(answers).find((k) => String(url).endsWith(k));
    return key ? Response.json(answers[key]) : Response.json(null);
  }));
}

test("the holidays step names the .ics file and says only all-day events are read", async () => {
  serve({ "/holiday-calendars": [] });
  render(<HolidaysStep onDone={() => {}} onSkip={() => {}} />);
  expect(await screen.findByText("Import a holiday calendar as an .ics file. Only all-day events are read.")).toBeVisible();
});

test("Salary with Tax estimate off and a yearly salary saved says where to turn it on, with a link", async () => {
  serve({ "/settings/salary": { currentSalary: { kind: "gross", grossAnnualCents: 6_100_000, fromPeriod: "2026-01" } } });
  render(<MonthlyTakeHomeForm today="2026-12-08" />);
  const link = await screen.findByRole("link", { name: "Settings, Pages and layout" });
  expect(link).toHaveAttribute("href", "#/settings/layout");
  expect(link.closest("p")).toHaveTextContent("Your saved salary, taxes and benefits still count. To edit them, turn Tax estimate on in Settings, Pages and layout.");
});

test("Mappings says what lifestyle groups are and that they change no amounts", async () => {
  serve({ "/settings/lifestyle-groups": null });
  render(<LifestyleGroupsCard />);
  expect(await screen.findByText(/Lifestyle groups are the headings What if gathers spending lines under\. They change no amounts\./)).toBeVisible();
});

// Task 3.5, row 110: lane 1's meaning sentence stands; only the "separated by commas" sentence goes (the input says it).
test("copy row 110: the Lifestyle groups line keeps the meaning sentence and drops the commas instruction", async () => {
  serve({ "/settings/lifestyle-groups": null });
  render(<LifestyleGroupsCard />);
  const line = await screen.findByText(/Lifestyle groups are the headings What if gathers spending lines under\./);
  expect(line.textContent).toBe("Lifestyle groups are the headings What if gathers spending lines under. They change no amounts. They show in this order. A category in no group goes under Other.");
  expect(screen.getAllByPlaceholderText("Categories, separated by commas").length).toBeGreaterThan(0);
});
