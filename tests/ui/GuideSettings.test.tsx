// @vitest-environment jsdom
// tests/ui/GuideSettings.test.tsx -- Settings, Guide.
// The guide-visibility store is mocked, mirroring
// page-answers.test.tsx, so the switch's own wiring is what is under test.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";

let show = true;
const setShowGuideLines = vi.fn(async (_next: boolean) => {});

vi.mock("../../src/ui/lib/guide-visibility", () => ({
  useShowGuideLines: () => show,
  setShowGuideLines: (next: boolean) => setShowGuideLines(next),
}));

import GuideSettings from "../../src/ui/GuideSettings";

afterEach(() => {
  cleanup();
  show = true;
  setShowGuideLines.mockReset();
  setShowGuideLines.mockResolvedValue(undefined as never);
});

describe("GuideSettings", () => {
  test("shows the switch in the store's current state", () => {
    show = false;
    const { getByRole } = render(<GuideSettings />);
    expect(getByRole("switch", { name: /This page answers/ }).getAttribute("aria-checked")).toBe("false");
  });

  test("flipping the switch calls setShowGuideLines", async () => {
    const { getByRole } = render(<GuideSettings />);
    fireEvent.click(getByRole("switch", { name: /This page answers/ }));
    await waitFor(() => expect(setShowGuideLines).toHaveBeenCalledWith(false));
  });

  test("a save that fails shows a plain message", async () => {
    setShowGuideLines.mockRejectedValue(new Error("network down"));
    const { getByRole, findByText } = render(<GuideSettings />);
    fireEvent.click(getByRole("switch", { name: /This page answers/ }));
    await findByText("Could not save. Try again.");
  });

  test("the first steps switch turns the card on and off", async () => {
    const puts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        puts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ show: true, enabled: true, dismissed: false, steps: [], doneCount: 0 }), { status: 200 });
      }
      return new Response(JSON.stringify({ show: false, enabled: false, dismissed: false, steps: [], doneCount: 0 }), { status: 200 });
    }));
    const { configureFirstStepsStore } = await import("../../src/ui/lib/first-steps-store");
    configureFirstStepsStore();
    const { getByRole } = render(<GuideSettings />);
    const sw = () => getByRole("switch", { name: "Show the first steps card" });
    await waitFor(() => expect(sw().getAttribute("aria-checked")).toBe("false"));
    fireEvent.click(sw());
    await waitFor(() => expect(puts).toEqual([{ enabled: true, dismissed: false }]));
    await waitFor(() => expect(sw().getAttribute("aria-checked")).toBe("true"));
    fireEvent.click(sw());
    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[1]).toEqual({ enabled: false, dismissed: false });
    vi.unstubAllGlobals();
  });
});
