import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
const opener = vi.hoisted(() => vi.fn(async (_folder: string) => {}));
vi.mock("../../server/platform.js", async importOriginal => ({ ...await importOriginal<typeof import("../../server/platform.js")>(), openFolder: opener }));
let server: Server; let base: string;
beforeAll(async () => {
  vi.stubEnv("LOCALAPPDATA", mkdtempSync(join(tmpdir(), "skl-open-folders-")));
  const { buildApp } = await import("../../server/app.js");
  await new Promise<void>(resolve => { server = buildApp().listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); vi.unstubAllEnvs(); });
test("folder buttons call the opener even when automatic browser opening is disabled", async () => {
  vi.stubEnv("FINANCE_NO_OPEN", "1");
  for (const path of ["/api/settings/backups/open-folder", "/api/setup/open-token-folder"]) {
    opener.mockClear();
    expect((await fetch(base + path, { method: "POST" })).status).toBe(204);
    expect(opener).toHaveBeenCalledExactlyOnceWith(expect.any(String));
    opener.mockRejectedValueOnce(new Error("Could not open the folder; the path is shown on this screen."));
    const response = await fetch(base + path, { method: "POST" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Could not open the folder; the path is shown on this screen." });
  }
});
