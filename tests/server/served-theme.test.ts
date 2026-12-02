// tests/server/served-theme.test.ts
//
// The page goes out with the saved theme already written into it, so a browser that has never
// opened the app (or has an older choice cached) still paints the right theme on the first frame.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let server: Server;
let baseUrl: string;
let setTheme: (t: "light" | "dark" | "system") => void;

beforeAll(async () => {
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "fin-theme-"));
  const dist = mkdtempSync(join(tmpdir(), "fin-dist-"));
  mkdirSync(join(dist, "assets"));
  writeFileSync(join(dist, "index.html"), '<!doctype html>\n<html lang="en"><head><title>Invented</title></head><body></body></html>');
  writeFileSync(join(dist, "assets", "app.js"), "// invented");
  const { buildApp } = await import("../../server/app.js");
  ({ setTheme } = await import("../../server/services/settingsService.js"));
  await new Promise<void>((resolve) => {
    server = buildApp(dist).listen(0, "127.0.0.1", () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("the served page carries the saved theme", () => {
  test.each(["light", "dark", "system"] as const)("%s", async (theme) => {
    setTheme(theme);
    for (const path of ["/", "/index.html", "/some/deep/link"]) {
      const html = await (await fetch(`${baseUrl}${path}`)).text();
      expect(html, path).toContain(`<html data-theme="${theme}" lang="en">`);
    }
  });

  test("other files go out untouched", async () => {
    expect(await (await fetch(`${baseUrl}/assets/app.js`)).text()).toBe("// invented");
  });
});
