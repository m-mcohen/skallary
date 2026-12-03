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
