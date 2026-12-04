import { afterAll, beforeAll, expect, test } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { idleStopMessage, reopenInstruction } from "../../server/idleStop.js";
import { buildApp } from "../../server/app.js";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = buildApp().listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

test("GET /api/health says it is ok and how this system reopens the app", async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, reopen: reopenInstruction(false) });
});

test("the reopen wording is one sentence for each system, regular and sample, and the console line uses it", () => {
  const expected = {
    win32: ["Open it again from the Start menu.", "Open it again with Start-Sample.cmd."],
    darwin: ["Open it again with start.sh.", "Open it again with start-sample.sh."],
    linux: ["Open it again with start.sh.", "Open it again with start-sample.sh."],
  } as const;
  for (const platform of ["win32", "darwin", "linux"] as const) {
    expect(reopenInstruction(false, platform)).toBe(expected[platform][0]);
    expect(reopenInstruction(true, platform)).toBe(expected[platform][1]);
    expect(idleStopMessage(true, platform)).toContain(expected[platform][1]);
    expect(idleStopMessage(false, platform)).toContain(expected[platform][0]);
  }
});
