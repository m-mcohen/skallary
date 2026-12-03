import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
let server: Server; let base: string;
beforeAll(async () => {
  vi.stubEnv("LOCALAPPDATA", mkdtempSync(join(tmpdir(), "skl-open-folders-")));
  const { buildApp } = await import("../../server/app.js");
  await new Promise<void>(resolve => { server = buildApp().listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); vi.unstubAllEnvs(); });
test("the open-folder buttons no longer refuse off Windows", async () => {
  for (const file of ["backupRoutes.ts", "settingsRoutes.ts"]) expect(readFileSync(new URL(`../../server/api/${file}`, import.meta.url), "utf8")).not.toContain("Windows only");
  for (const path of ["/api/settings/backups/open-folder", "/api/setup/open-token-folder"]) expect((await fetch(base + path, { method: "POST" })).status).toBe(204);
});
