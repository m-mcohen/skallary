// tests/server/page-layout.test.ts -- the saved page layout: service and routes, on a temporary database.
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
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "fin-page-layout-"));
  layout = await import("../../server/services/layoutService.js");
  const { buildApp } = await import("../../server/app.js");
  await new Promise<void>((resolve) => {
    server = buildApp().listen(0, "127.0.0.1", () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});

test("nothing saved reads as the standard layout", () => {
  expect(layout.getPageLayout()).toEqual({ hidden: [], order: {} });
});

test("a good layout saves and reads back; a bad one throws and keeps the old", () => {
  layout.setPageLayout({ hidden: ["goals"], order: {} });
  expect(() => layout.setPageLayout({ hidden: ["settings"], order: {} })).toThrow("Settings cannot be hidden.");
  expect(layout.getPageLayout()).toEqual({ hidden: ["goals"], order: {} });
});

test("the routes answer under /api and the older routes still answer", async () => {
  const get = await fetch(`${baseUrl}/api/settings/page-layout`);
  expect(get.status).toBe(200);
  const put = await fetch(`${baseUrl}/api/settings/page-layout`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hidden: ["help"], order: {} }),
  });
  expect(put.status).toBe(400);
  expect(await put.json()).toEqual({ error: "Help cannot be hidden." });
  const health = await fetch(`${baseUrl}/api/health`);
  expect(health.status).toBe(200);
});
