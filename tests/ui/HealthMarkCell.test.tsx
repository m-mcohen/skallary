// @vitest-environment jsdom
// tests/ui/HealthMarkCell.test.tsx -- the per-row HSA switch stays on the row, on or off.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import HealthMarkCell from "../../src/ui/transactions/HealthMarkCell";

afterEach(cleanup);

test("on when counted; turning it off saves false", () => {
  const onSave = vi.fn(async () => {});
  render(<HealthMarkCell counted potName="HSA" onSave={onSave} />);
  const sw = screen.getByRole("switch", { name: "Counts toward HSA" });
  expect(sw.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(sw);
  expect(onSave).toHaveBeenCalledWith(false);
});

test("still there when not counted, off; turning it on saves true", () => {
  const onSave = vi.fn(async () => {});
  render(<HealthMarkCell counted={false} potName="HSA" onSave={onSave} />);
  const sw = screen.getByRole("switch", { name: "Counts toward HSA" });
  expect(sw.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(sw);
  expect(onSave).toHaveBeenCalledWith(true);
});

test("a refused change says why and leaves the switch as it was", async () => {
  render(<HealthMarkCell counted potName="HSA" onSave={async () => { throw new Error("The change could not be saved."); }} />);
  fireEvent.click(screen.getByRole("switch", { name: "Counts toward HSA" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The change could not be saved.");
  expect(screen.getByRole("switch", { name: "Counts toward HSA" }).getAttribute("aria-checked")).toBe("true");
});
