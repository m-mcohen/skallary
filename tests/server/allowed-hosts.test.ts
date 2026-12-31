// The one way another device may reach the app: its exact address, named when the server starts.
import type { AddressInfo } from "node:net";
import type { Request, Response } from "express";
import { request } from "node:http";
import { afterEach, describe, expect, test, vi } from "vitest";
import { allowedHosts, makeOriginGuard } from "../../server/security.js";

const NAME = "money.example.net";
const port = 4321;

function passes(allowed: string[], method: string, headers: Request["headers"]): boolean {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  makeOriginGuard(allowed)({ method, headers, socket: { localPort: port } } as Request, res as unknown as Response, next);
  if (next.mock.calls.length === 0) expect(res.status).toHaveBeenCalledWith(403);
  return next.mock.calls.length === 1;
}

describe("the names in SKALLARY_ALLOWED_HOSTS", () => {
  test("none by default, and a list is read name by name", () => {
    expect(allowedHosts({})).toEqual([]);
    expect(allowedHosts({ SKALLARY_ALLOWED_HOSTS: "" })).toEqual([]);
    expect(allowedHosts({ SKALLARY_ALLOWED_HOSTS: " Money.Example.net , two.example.net" })).toEqual([NAME, "two.example.net"]);
  });

  test("anything but a plain full name stops the start, so a typo never opens more than was meant", () => {
    for (const bad of ["*", "*.example.net", "https://money.example.net", "money.example.net:443", "money", "money.example.net/x", ".example.net", "10.0.0.5"]) {
      expect(() => allowedHosts({ SKALLARY_ALLOWED_HOSTS: bad })).toThrow(/SKALLARY_ALLOWED_HOSTS/);
    }
  });
});

describe("the guard", () => {
  test("without a list, the name is refused as before", () => {
    expect(passes([], "GET", { host: NAME })).toBe(false);
  });

  test("the listed name is served, and nothing that only looks like it", () => {
    expect(passes([NAME], "GET", { host: NAME })).toBe(true);
    for (const host of ["evil.example", `${NAME}.evil.example`, `x.${NAME}`, `${NAME}:443`, "10.0.0.5", undefined]) {
      expect(passes([NAME], "GET", { host })).toBe(false);
    }
  });

  test("a change through the listed name needs that name's own https page", () => {
    expect(passes([NAME], "POST", { host: NAME, origin: `https://${NAME}` })).toBe(true);
    expect(passes([NAME], "POST", { host: NAME })).toBe(true); // the command line sends no Origin
    for (const origin of [`http://${NAME}`, "https://evil.example", `https://${NAME}.evil.example`, `http://127.0.0.1:${port}`, "null"]) {
      expect(passes([NAME], "POST", { host: NAME, origin })).toBe(false);
    }
    expect(passes([NAME, "two.example.net"], "POST", { host: NAME, origin: "https://two.example.net" })).toBe(false);
  });

  test("another site's page is refused on the listed name too", () => {
    for (const method of ["GET", "POST"]) expect(passes([NAME], method, { host: NAME, "sec-fetch-site": "cross-site" })).toBe(false);
  });

  test("this computer's own address works as before", () => {
    expect(passes([NAME], "POST", { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}` })).toBe(true);
    expect(passes([NAME], "POST", { host: `127.0.0.1:${port}`, origin: `https://${NAME}` })).toBe(false);
  });
});

describe("the running app", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("reads the list when it is built", async () => {
    vi.stubEnv("SKALLARY_ALLOWED_HOSTS", NAME);
    const { buildApp } = await import("../../server/app.js");
    const server = buildApp().listen(0, "127.0.0.1");
    await new Promise((ok) => server.once("listening", ok));
    const status = (host: string) => new Promise<number>((ok, fail) => {
      request({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", path: "/api/health", headers: { host } }, (r) => { r.resume(); ok(r.statusCode!); }).on("error", fail).end();
    });
    try {
      expect(await status(NAME)).toBe(200);
      expect(await status("evil.example")).toBe(403);
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });
});
