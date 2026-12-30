// @vitest-environment jsdom
// tests/ui/HealthMarkCell.test.tsx -- the per-row HSA switch stays on the row, on or off.
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import HealthMarkCell from "../../src/ui/transactions/HealthMarkCell";

afterEach(cleanup);

test("on when counted; turning it off saves false", () => {
  const onSave = vi.fn();
  render(<HealthMarkCell counted potName="HSA" onSave={onSave} />);
  const sw = screen.getByRole("switch", { name: "Counts toward HSA" });
  expect(sw.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(sw);
  expect(onSave).toHaveBeenCalledWith(false);
});

test("still there when not counted, off; turning it on saves true", () => {
  const onSave = vi.fn();
  render(<HealthMarkCell counted={false} potName="HSA" onSave={onSave} />);
  const sw = screen.getByRole("switch", { name: "Counts toward HSA" });
  expect(sw.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(sw);
  expect(onSave).toHaveBeenCalledWith(true);
});
