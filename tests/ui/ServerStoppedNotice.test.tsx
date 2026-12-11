// @vitest-environment jsdom
// tests/ui/ServerStoppedNotice.test.tsx
// When the server has stopped itself (server/idleStop.ts) and a page is still open, for
// instance a browser tab waking from sleep, the page says so instead of failing silently.
// Two failed heartbeats in a row show the notice; a later heartbeat that gets through hides it.
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { HEARTBEAT_MS, startHeartbeat } from "../../src/ui/lib/heartbeat";
import { ServerStoppedNotice } from "../../src/ui/ServerStoppedNotice";

// With no answer from the server ever, the page names no file: it cannot know the system or which sample.
const GENERAL = "Skallary has stopped because no window was open for a while. Open it again the same way you opened it before.";
const SAMPLE = GENERAL;

let stopHeartbeat: (() => void) | null = null;

afterEach(() => {
  stopHeartbeat?.();
  stopHeartbeat = null;
  cleanup();
  vi.useRealTimers();
});

/** A stand-in for the network: the server answers while `up` is true, and is gone otherwise. */
function server() {
  const state = { up: true };
  const fetchFn = vi.fn(async () => {
    if (!state.up) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  stopHeartbeat = startHeartbeat(fetchFn as unknown as typeof fetch);
  return state;
}

async function beat() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
  });
}

test("two failed heartbeats in a row show the notice; one that gets through hides it", async () => {
  vi.useFakeTimers();
  const s = server();
  render(<ServerStoppedNotice sample={false} />);

  await beat();
  expect(screen.queryByText(GENERAL)).toBeNull();

  s.up = false;
  await beat();
  // One failure could be a blip; the notice waits for a second.
  expect(screen.queryByText(GENERAL)).toBeNull();
  await beat();
  expect(screen.getByText(GENERAL)).toBeTruthy();
  expect(screen.getByRole("alertdialog")).toBeTruthy();

  s.up = true;
  await beat();
  expect(screen.queryByText(GENERAL)).toBeNull();
});

test("a failure, then a success, then a failure does not show it", async () => {
  vi.useFakeTimers();
  const s = server();
  render(<ServerStoppedNotice sample={false} />);
  s.up = false;
  await beat();
  s.up = true;
  await beat();
  s.up = false;
  await beat();
  expect(screen.queryByText(GENERAL)).toBeNull();
});

test("the notice cannot be dismissed, and the sample names no file it cannot know", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const s = server();
  render(<ServerStoppedNotice sample />);
  s.up = false;
  await beat();
  await beat();
  expect(screen.getByText(SAMPLE)).toBeTruthy();

  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.keyboard("{Escape}");
  expect(screen.getByText(SAMPLE)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

const REPLACED = "The sample was started again in a new tab. Close this tab and use the new one.";

test("a sample rebuilt under an open page shows the restarted notice, and it stays", async () => {
  vi.useFakeTimers();
  let build = "first";
  const fetchFn = vi.fn(async () => new Response(JSON.stringify({ ok: true, build }), { status: 200 }));
  stopHeartbeat = startHeartbeat(fetchFn as unknown as typeof fetch);
  render(<ServerStoppedNotice sample={true} />);

  await beat();
  await beat();
  expect(screen.queryByText(REPLACED)).toBeNull();

  build = "second";
  await beat();
  expect(screen.getByText(REPLACED)).toBeTruthy();
  expect(screen.getByRole("alertdialog")).toBeTruthy();
  // The new sample keeps answering, but this page still belongs to the old one.
  await beat();
  expect(screen.getByText(REPLACED)).toBeTruthy();
});

test("answers without a build mark never show the restarted notice", async () => {
  vi.useFakeTimers();
  server();
  render(<ServerStoppedNotice sample={false} />);
  await beat();
  await beat();
  expect(screen.queryByText(REPLACED)).toBeNull();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("a sample rebuilt in the page's first half minute still shows the restarted notice", async () => {
  vi.useFakeTimers();
  let build = "first";
  const fetchFn = vi.fn(async () => new Response(JSON.stringify({ ok: true, build }), { status: 200 }));
  stopHeartbeat = startHeartbeat(fetchFn as unknown as typeof fetch);
  render(<ServerStoppedNotice sample={true} />);
  // The page asks once as it opens, so it knows which build it belongs to.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  build = "second";
  await beat();
  expect(screen.getByText(REPLACED)).toBeTruthy();
});

const STOPPED = "Skallary has stopped because no window was open for a while. ";
const SYSTEMS = [
  { name: "Windows", general: "Open it again from the Start menu.", sample: "Open it again with Start-Sample.cmd." },
  { name: "Mac", general: "Open it again with start.sh.", sample: "Open it again with start-sample.sh." },
  { name: "Linux", general: "Open it again with start.sh.", sample: "Open it again with start-sample.sh." },
];

// The server names its own way to reopen in its health answer; the page keeps it for when the server is gone.
for (const system of SYSTEMS) {
  for (const sample of [false, true]) {
    test(`${system.name}: the ${sample ? "sample" : "regular"} notice tells how that system reopens the app`, async () => {
      vi.useFakeTimers();
      const reopen = sample ? system.sample : system.general;
      let up = true;
      const fetchFn = vi.fn(async () => {
        if (!up) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ ok: true, reopen }), { status: 200 });
      });
      stopHeartbeat = startHeartbeat(fetchFn as unknown as typeof fetch);
      render(<ServerStoppedNotice sample={sample} />);
      await beat();
      up = false;
      await beat();
      await beat();
      expect(screen.getByText(STOPPED + reopen)).toBeTruthy();
    });
  }
}
