// @vitest-environment jsdom
// tests/ui/SettingsCopy.test.tsx
//
// Task 3.5, rows 126-136: the Guide, Appearance, Backups, Household and About screens' explanations, one short
// line each, and the lines the owner kept. The server is a stub; every value is invented.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("../../src/ui/lib/guide-visibility", () => ({ useShowGuideLines: () => true, setShowGuideLines: async () => {} }));

import AppearanceSettings from "../../src/ui/AppearanceSettings";
import AboutSettings from "../../src/ui/AboutSettings";
import BackupSettings from "../../src/ui/BackupSettings";
import GuideSettings from "../../src/ui/GuideSettings";
import HouseholdSettings from "../../src/ui/HouseholdSettings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(answers: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const key = Object.keys(answers).find((k) => String(url).endsWith(k));
    return key ? Response.json(answers[key]) : Response.json(null);
  }));
}

describe("copy rows 125-136", () => {
  test("Guide: no question under the heading; the switch line is one short sentence (rows 125, 126)", () => {
    render(<GuideSettings />);
    expect(screen.getByRole("heading", { name: "Guide" })).toBeTruthy();
    expect(screen.queryByText("Should every page say what it answers?")).toBeNull();
    expect(screen.getByText("Off hides the line on every screen. Help still explains each screen.")).toBeTruthy();
  });

  test("Appearance: no line under the heading; Match my computer reads short (rows 127, 128)", () => {
    render(<AppearanceSettings />);
    expect(screen.getByRole("heading", { name: "Appearance" })).toBeTruthy();
    expect(screen.queryByText("Light or dark colors for every screen.")).toBeNull();
    expect(screen.getByText("Match my computer follows your computer's light or dark setting.")).toBeTruthy();
  });

  test("Backups: one short line each; the second folder says it is not encrypted (rows 129, 130, 131)", async () => {
    serve({ "/settings/backups": { folder: "C:/Example/backups", count: 3, lastMadeAt: null, copyFolder: null, copyStatus: null } });
    render(<BackupSettings />);
    await screen.findByText("C:/Example/backups");
    expect(screen.getByText("A copy of your data is saved once a day.")).toBeTruthy();
    expect(screen.getByText(/^Keeps one backup for each of the last \d+ days used, and one a month for \d+ months\. Older backups the app made are deleted\.$/)).toBeTruthy();
    expect(screen.getByText("Optional second folder, such as a USB drive. The copy is not encrypted, so pick a folder only you can reach.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/so you can go back to an earlier day|never touches other files|cloud-synced folder/);
  });

  test("Household: the blank-name hint stays and the still-to-set-up line is one sentence (rows 132, 133)", async () => {
    serve({});
    render(<HouseholdSettings />);
    await screen.findByText("Still to set up");
    expect(screen.getByText("Leave this blank if there is no partner.")).toBeTruthy();
    expect(screen.getByText("Steps you skipped or have not reached.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Each opens where you left off/);
  });

  test("About: the version, the privacy statement and the licence notice are kept (rows 134, 135, 136)", () => {
    render(<AboutSettings />);
    expect(screen.getByText(/^Version \d/)).toBeTruthy();
    expect(screen.getByText("A budget that runs on your own computer. Your data stays here. Skallary uses the internet to sync with your bank link and look up public mortgage rates.")).toBeTruthy();
    expect(screen.getByText("Free software under the GNU Affero General Public License 3.0 or later. Shared as is, without support.")).toBeTruthy();
  });
});
