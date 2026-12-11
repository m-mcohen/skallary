// @vitest-environment jsdom
// tests/ui/StarterRulesChecklist.test.tsx -- choice c sends exactly the ticked stores' rules, every
// spelling of a ticked store included; nothing ticked sends an empty list (the categories only).
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { STARTER_RULES } from "../../src/domain/starter-set";
import { StarterRulesChecklist } from "../../src/ui/setup/StarterRulesChecklist";

const onApply = vi.fn(async (_ids: string[]) => {});
const onApplied = vi.fn();
const view = () => render(<StarterRulesChecklist rules={[...STARTER_RULES]} onApply={onApply} onApplied={onApplied} />);

afterEach(() => { cleanup(); onApply.mockClear(); onApplied.mockClear(); });

// Task 3.5, row 150: lane 1's "starting set" wording stays; "for you" and the closing sentence go.
test("copy row 150: the checklist line is two short sentences", () => {
  view();
  const line = screen.getByText(/^Tick a store and its purchases are filed under the category shown\./);
  expect(line.textContent?.replace(/\s+/g, " ")).toBe("Tick a store and its purchases are filed under the category shown. The starting set's categories are added either way.");
  expect(document.body.textContent).not.toMatch(/You can change any of this later/);
});

test("ticking a store sends all of its rules and no others", async () => {
  view();
  await userEvent.click(screen.getByRole("checkbox", { name: "Amazon" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Netflix" }));
  await userEvent.click(screen.getByRole("button", { name: "File 2 stores this way" }));
  const ids = STARTER_RULES.filter((r) => r.name === "Amazon" || r.name === "Netflix").map((r) => r.id);
  expect(ids.length).toBe(3);
  expect(onApply).toHaveBeenCalledWith(ids);
  await waitFor(() => expect(onApplied).toHaveBeenCalled());
});

test("with nothing ticked, an empty list is sent: the categories only", async () => {
  view();
  await userEvent.click(screen.getByRole("button", { name: "Add the categories only" }));
  expect(onApply).toHaveBeenCalledWith([]);
});

test("a failed save stays on the checklist with its message", async () => {
  onApply.mockRejectedValueOnce(new Error("The pack is gone."));
  view();
  await userEvent.click(screen.getByRole("button", { name: "Add the categories only" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The pack is gone.");
  expect(onApplied).not.toHaveBeenCalled();
});

test("a shared store name shows and selects each destination separately", async () => {
  render(<StarterRulesChecklist rules={[
    { id: "food", name: "Example Market", match: "example food", planningCategory: "Groceries" },
    { id: "food-alt", name: "Example Market", match: "example grocery", planningCategory: "Groceries" },
    { id: "fuel", name: "Example Market", match: "example fuel", planningCategory: "Gas" },
  ]} onApply={onApply} onApplied={onApplied} />);
  const { within } = await import("@testing-library/react");
  const food = within(screen.getByRole("group", { name: "Groceries" })).getByRole("checkbox", { name: "Example Market" });
  const fuel = within(screen.getByRole("group", { name: "Gas" })).getByRole("checkbox", { name: "Example Market" });
  await userEvent.click(food);
  expect(fuel.getAttribute("aria-checked")).toBe("false");
  await userEvent.click(screen.getByRole("button", { name: "File 1 store this way" }));
  expect(onApply).toHaveBeenLastCalledWith(["food", "food-alt"]);
  await userEvent.click(food);
  await userEvent.click(fuel);
  await userEvent.click(screen.getByRole("button", { name: "File 1 store this way" }));
  expect(onApply).toHaveBeenLastCalledWith(["fuel"]);
});
