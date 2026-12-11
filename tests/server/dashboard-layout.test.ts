// tests/server/dashboard-layout.test.ts -- the saved Dashboard layout: service and routes, on a temporary database.
import { afterAll, beforeAll, expect, test } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let layout: typeof import("../../server/services/layoutService.js");
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "fin-dash-layout-"));
  layout = await import("../../server/services/layoutService.js");
  const { buildApp } = await import("../../server/app.js");
  await new Promise<void>((resolve) => {
    server = buildApp().listen(0, "127.0.0.1", () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Loading the whole app can take longer than the default 10 seconds when the full suite runs at once.
}, 60000);

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});

test("nothing saved reads as the standard layout", () => {
  expect(layout.getDashboardLayout()).toEqual({ hidden: [], shownAnyway: [], sections: [], cards: {} });
});

test("a good layout saves and reads back; a bad one throws and keeps the old", () => {
  layout.setDashboardLayout({ hidden: ["burn"], shownAnyway: [], sections: ["goals"], cards: {} });
  expect(() => layout.setDashboardLayout({ hidden: ["nope"] })).toThrow('There is no Dashboard card called "nope".');
  expect(layout.getDashboardLayout()).toEqual({ hidden: ["burn"], shownAnyway: [], sections: ["goals"], cards: {} });
});

test("the routes answer under /api; a refused save is a 400 and keeps the old value", async () => {
  const put = await fetch(`${baseUrl}/api/settings/dashboard-layout`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hidden: ["nope"] }),
  });
  expect(put.status).toBe(400);
  expect(await put.json()).toEqual({ error: 'There is no Dashboard card called "nope".' });
  const get = await fetch(`${baseUrl}/api/settings/dashboard-layout`);
  expect(get.status).toBe(200);
  expect(await get.json()).toEqual({ hidden: ["burn"], shownAnyway: [], sections: ["goals"], cards: {} });
});
