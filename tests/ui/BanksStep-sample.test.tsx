// @vitest-environment jsdom
// tests/ui/BanksStep-sample.test.tsx -- the walk-through sample's bank step: "Use the sample bank"
// loads the invented household's year, once, and moves the interview on. A real install and the
// filled sample never show the button. Values invented.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const LINE = "In your own copy, this is where SimpleFIN connects. Skallary never sees your bank password.";
const CANNOT_LINK = /cannot be linked to a bank/i;

let instance: { sample: boolean; walkthrough: boolean };
let bank: () => Promise<Response>;
let bankCalls: number;

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

beforeEach(() => {
  instance = { sample: true, walkthrough: true };
  bankCalls = 0;
  bank = async () => json({ accounts: 7, transactions: 500 });
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/instance") return json(instance);
    if (url === "/api/sample/bank" && init?.method === "POST") {
      bankCalls++;
      return bank();
    }
    if (url === "/api/simplefin/status") {
      return json({ connected: false, lastSyncedAt: null, earliestBackfilled: null, lastErrors: [], accountsNeedingType: [], setupTokenPath: "C:\\sample\\simplefin-token.txt" });
    }
    return json([]);
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A fresh copy of the step, so the instance answer is asked again. */
async function renderStep() {
  vi.resetModules();
  const { default: BanksStep } = await import("../../src/ui/setup/BanksStep");
  const onDone = vi.fn();
  const onSkip = vi.fn();
  render(<BanksStep onDone={onDone} onSkip={onSkip} />);
  return { onDone, onSkip };
}

test("walk-through sample shows the button and the SimpleFIN line", async () => {
  await renderStep();
  expect(await screen.findByRole("button", { name: "Use the sample bank" })).toBeTruthy();
  expect(screen.getByText(LINE)).toBeTruthy();
  expect(screen.getByText(/reads your banks through SimpleFIN Bridge/)).toBeTruthy();
  expect(screen.queryByText(CANNOT_LINK)).toBeNull();
});

// Fold-in: the sample now holds two years, so the loading line says two.
test("copy BanksStep fold-in: while the sample bank loads the step says two years, not a year", async () => {
  let release: (r: Response) => void = () => {};
  bank = () => new Promise<Response>((resolve) => { release = resolve; });
  const user = userEvent.setup();
  await renderStep();
  await user.click(await screen.findByRole("button", { name: "Use the sample bank" }));
  expect((await screen.findByRole("status")).textContent).toBe("Loading two years of sample accounts and transactions.");
  expect(screen.queryByText(/Loading a year of sample/)).toBeNull();
  release(json({ accounts: 7, transactions: 500 }));
});

test("walk-through sample says only to press Use the sample bank", async () => {
  await renderStep();
  await screen.findByRole("button", { name: "Use the sample bank" });
  expect(screen.getByText("Press Use the sample bank below.")).toBeTruthy();
  expect(screen.queryByText("Press Connect below.")).toBeNull();
  expect(screen.queryByText(/no Connect button/)).toBeNull();
});

test("a real install keeps its own sentence: Press Connect below", async () => {
  instance = { sample: false, walkthrough: false };
  await renderStep();
  expect(await screen.findByText("Press Connect below.")).toBeTruthy();
  expect(screen.queryByText("Press Use the sample bank below.")).toBeNull();
});

test("walk-through sample hides the real bank controls", async () => {
  await renderStep();
  await screen.findByRole("button", { name: "Use the sample bank" });
  // Give any bank connection card time to load, so its absence is real.
  await new Promise((r) => setTimeout(r, 50));
  for (const name of ["Connect", "Sync now", "Reconnect", "Open the folder", "Create rules from past categories", "Rebuild learned rules"]) {
    expect(screen.queryByRole("button", { name }), name).toBeNull();
  }
  expect(screen.queryByText("Bank connection")).toBeNull();
  expect(screen.queryByText(CANNOT_LINK)).toBeNull();
});

test("pressing it disables the button, loads, then calls onDone", async () => {
  let finish!: (r: Response) => void;
  bank = () => new Promise<Response>((resolve) => { finish = resolve; });
  const { onDone } = await renderStep();
  const user = userEvent.setup();
  const button = await screen.findByRole("button", { name: "Use the sample bank" });
  await user.click(button);
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
  await user.click(button);
  expect(bankCalls).toBe(1);
  expect(onDone).not.toHaveBeenCalled();
  finish(json({ accounts: 7, transactions: 500 }));
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(bankCalls).toBe(1);
});

test("a failed load shows the server's words and does not advance", async () => {
  bank = async () => json({ ok: false, error: "The sample bank could not be loaded. Nothing was changed." }, 500);
  const { onDone } = await renderStep();
  const user = userEvent.setup();
  const button = await screen.findByRole("button", { name: "Use the sample bank" });
  await user.click(button);
  expect(await screen.findByText("The sample bank could not be loaded. Nothing was changed.")).toBeTruthy();
  expect(onDone).not.toHaveBeenCalled();
  expect((button as HTMLButtonElement).disabled).toBe(false);
});

test("an unreachable app gives a plain sentence, not the browser's words", async () => {
  bank = async () => { throw new TypeError("Failed to fetch"); };
  const { onDone } = await renderStep();
  const user = userEvent.setup();
  const button = await screen.findByRole("button", { name: "Use the sample bank" });
  await user.click(button);
  expect(await screen.findByText("The app is not answering. Start the sample again with Start-Sample.cmd.")).toBeTruthy();
  expect(screen.queryByText(/Failed to fetch/)).toBeNull();
  expect(onDone).not.toHaveBeenCalled();
  expect((button as HTMLButtonElement).disabled).toBe(false);
});

test("a 409 still advances", async () => {
  bank = async () => json({ ok: false, error: "The sample bank is already loaded." }, 409);
  const { onDone } = await renderStep();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Use the sample bank" }));
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
});

test("real install and filled sample show no button", async () => {
  for (const answer of [{ sample: false, walkthrough: false }, { sample: true, walkthrough: false }]) {
    instance = answer;
    await renderStep();
    await screen.findByText("Bank connection");
    // The filled sample keeps its "cannot be linked" note; a real install has none.
    if (answer.sample) await screen.findByText(CANNOT_LINK);
    else expect(screen.queryByText(CANNOT_LINK)).toBeNull();
    expect(screen.queryByRole("button", { name: "Use the sample bank" })).toBeNull();
    expect(screen.queryByText(LINE)).toBeNull();
    // The real bank controls stay.
    expect(screen.getByRole("button", { name: "Connect" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sync now" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open the folder" })).toBeTruthy();
    cleanup();
  }
});
