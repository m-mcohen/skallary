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

  test("a save that fails is announced, and the switch points to the message", async () => {
    setShowGuideLines.mockRejectedValue(new Error("network down"));
    const { getByRole, findByRole } = render(<GuideSettings />);
    const sw = getByRole("switch", { name: /This page answers/ });
    fireEvent.click(sw);
    const alert = await findByRole("alert");
    expect(alert.textContent).toBe("Could not save. Try again.");
    expect(sw.getAttribute("aria-describedby")).toBe(alert.id);
  });

  test("a first steps save that fails is announced, and the switch points to the message", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "PUT"
        ? new Response("{}", { status: 500 })
        : new Response(JSON.stringify({ show: false, enabled: false, dismissed: false, steps: [], doneCount: 0 }), { status: 200 })));
    const { configureFirstStepsStore } = await import("../../src/ui/lib/first-steps-store");
    configureFirstStepsStore();
    const { getByRole, findByRole } = render(<GuideSettings />);
    const sw = getByRole("switch", { name: "Show the first steps card" });
    fireEvent.click(sw);
    const alert = await findByRole("alert");
    expect(alert.textContent).toBe("Could not save. Try again.");
    expect(sw.getAttribute("aria-describedby")).toBe(alert.id);
    vi.unstubAllGlobals();
  });

  test("the first steps switch turns the card on and off", async () => {
    const puts: unknown[] = [];
    let saved = { enabled: false, dismissed: false };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      // A pretend server: it keeps what was sent and answers with it.
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { enabled: boolean; dismissed: boolean };
        puts.push(body);
        saved = { ...saved, ...body };
      }
      return new Response(JSON.stringify({ show: saved.enabled && !saved.dismissed, ...saved, steps: [], doneCount: 0 }), { status: 200 });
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
    // The switch settles off, as the server now has it.
    await new Promise((r) => setTimeout(r, 30));
    expect(sw().getAttribute("aria-checked")).toBe("false");
    vi.unstubAllGlobals();
  });
});
