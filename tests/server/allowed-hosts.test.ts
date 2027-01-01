// The one way another device may reach the app: its exact address, named when the server starts.
import type { AddressInfo } from "node:net";
import type { Request, Response } from "express";
import { request } from "node:http";
import { afterEach, describe, expect, test, vi } from "vitest";
import { allowedDevices, allowedHosts, makeOriginGuard } from "../../server/security.js";

const NAME = "money.example.net";
const port = 4321;

function passes(allowed: string[], method: string, headers: Request["headers"], devices: string[] | null = null): boolean {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  makeOriginGuard(allowed, devices)({ method, headers, socket: { localPort: port } } as Request, res as unknown as Response, next);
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

describe("the devices in SKALLARY_ALLOWED_DEVICES", () => {
  const PHONE = "100.64.0.7";
  const PHONE6 = "fd00::7";
  const from = (address: string | undefined, host = NAME) => ({ host, "x-forwarded-host": host, ...(address === undefined ? {} : { "x-forwarded-for": address }) });

  test("no list means the proxy decides, and an address that is not one stops the start", () => {
    expect(allowedDevices({})).toBeNull();
    expect(allowedDevices({ SKALLARY_ALLOWED_DEVICES: ` ${PHONE} , FD00::7` })).toEqual([PHONE, PHONE6]);
    for (const bad of ["", " , ", "phone", "100.64.0.0/10", "100.64.0.7:443", "*", `${PHONE} 100.64.0.8`]) {
      expect(() => allowedDevices({ SKALLARY_ALLOWED_DEVICES: bad })).toThrow(/SKALLARY_ALLOWED_DEVICES/);
    }
  });

  test("only a listed device is served, for reads and changes", () => {
    for (const method of ["GET", "POST"]) {
      expect(passes([NAME], method, from(PHONE), [PHONE, PHONE6])).toBe(true);
      expect(passes([NAME], method, from(PHONE6), [PHONE, PHONE6])).toBe(true);
      for (const other of ["100.64.0.8", "100.64.0.70", "", `${PHONE}, 100.64.0.8`, `100.64.0.8, ${PHONE}`, undefined]) {
        expect(passes([NAME], method, from(other), [PHONE, PHONE6])).toBe(false);
      }
    }
  });

  test("another device cannot pass as this computer by sending its name", () => {
    const local = `127.0.0.1:${port}`;
    expect(passes([NAME], "GET", from("100.64.0.8", local), [PHONE])).toBe(false);
    expect(passes([NAME], "GET", from(undefined, local), [PHONE])).toBe(false);
    expect(passes([NAME], "GET", { host: NAME }, [PHONE])).toBe(false);
    expect(passes([NAME], "POST", { host: local }, [PHONE])).toBe(true); // a program on this computer, not through the proxy
  });
});

describe("the running app", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("reads the list when it is built", async () => {
    vi.stubEnv("SKALLARY_ALLOWED_HOSTS", NAME);
    vi.stubEnv("SKALLARY_ALLOWED_DEVICES", "100.64.0.7");
    const { buildApp } = await import("../../server/app.js");
    const server = buildApp().listen(0, "127.0.0.1");
    await new Promise((ok) => server.once("listening", ok));
    const status = (host: string, device: string) => new Promise<number>((ok, fail) => {
      request({ port: (server.address() as AddressInfo).port, host: "127.0.0.1", path: "/api/health", headers: { host, "x-forwarded-for": device } }, (r) => { r.resume(); ok(r.statusCode!); }).on("error", fail).end();
    });
    try {
      expect(await status(NAME, "100.64.0.7")).toBe(200);
      expect(await status(NAME, "100.64.0.8")).toBe(403);
      expect(await status("evil.example", "100.64.0.7")).toBe(403);
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });
});
