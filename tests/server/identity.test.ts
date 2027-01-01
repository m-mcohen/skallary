// Who a request comes from: the proxy's sign-in name, and nothing a visitor can make up beside it.
import type { Request } from "express";
import { describe, expect, test } from "vitest";
import { makeWhoAsked, signIns } from "../../server/identity.js";

const ME = "alex@example.net", SAM = "sam@example.net", NAME = "money.example.net", PHONE = "100.64.0.7";
const env = { SKALLARY_ALLOWED_HOSTS: NAME, SKALLARY_ALLOWED_DEVICES: PHONE, SKALLARY_SIGN_IN_ME: ME, SKALLARY_SIGN_IN_PARTNER: SAM };
const local = { host: "127.0.0.1:4321" };
const proxied = (login?: string) => ({ host: NAME, "x-forwarded-for": PHONE, "x-forwarded-host": NAME, ...(login === undefined ? {} : { "tailscale-user-login": login }) });
const who = (e: Record<string, string>, headers: object, path = "/goals", method = "POST") =>
  makeWhoAsked(e)({ method, path, headers, socket: { localPort: 4321 } } as unknown as Request);

test("a listed device is the person whose sign-in it carries", () => {
  expect(who(env, proxied(ME))).toBe("me");
  expect(who(env, proxied(" ALEX@Example.net "))).toBe("me");
  expect(who(env, proxied(SAM))).toBe("partner");
});

test("the settings are trimmed and lowercased too, and either one may be alone", () => {
  const base = { SKALLARY_ALLOWED_DEVICES: PHONE };
  expect(who({ ...base, SKALLARY_SIGN_IN_ME: " Alex@Example.NET " }, proxied(ME))).toBe("me");
  expect(who({ ...base, SKALLARY_SIGN_IN_PARTNER: SAM }, proxied(SAM))).toBe("partner");
  expect(who({ ...base, SKALLARY_SIGN_IN_PARTNER: SAM }, proxied(ME))).toBe("unknown");
});

test("anything else is not recognized, never guessed", () => {
  for (const login of [undefined, "", "other@example.net", `${ME}, ${SAM}`, `x${ME}`, `${ME}.example.net`]) expect(who(env, proxied(login))).toBe("unknown");
  expect(who(env, { ...proxied(), "tailscale-user-login": [ME] })).toBe("unknown");
  expect(who({ SKALLARY_ALLOWED_HOSTS: NAME }, proxied(ME))).toBe("unknown");
});

test("any sign of the proxy counts as through the proxy", () => {
  const signed = { "tailscale-user-login": ME };
  for (const headers of [{ ...local, "x-forwarded-for": PHONE }, { ...local, "x-forwarded-host": NAME }, { host: NAME }]) {
    expect(who(env, { ...headers, ...signed })).toBe("me");
    expect(who(env, headers)).toBe("unknown");
    expect(who(env, headers, "/bank/sync")).toBe("unknown");
  }
});

test("a name sent without the proxy is not believed", () => expect(who(env, { ...local, "tailscale-user-login": ME })).toBe("server"));

test("the server's own bank sync is automatic, and its other changes are the server's", () => {
  expect(who(env, local, "/bank/sync")).toBe("auto");
  expect(who(env, local, "/simplefin/sync")).toBe("auto");
  expect(who(env, local, "/Bank/SYNC/")).toBe("auto");
  expect(who(env, { host: "localhost:4321" }, "/bank/sync")).toBe("auto");
  expect(who(env, local)).toBe("server");
  for (const path of ["/bank/sync//", "/bank/sync/x", "/x/bank/sync", "/bank/syncs", "/api/bank/sync"]) expect(who(env, local, path)).toBe("server");
  for (const method of ["PUT", "PATCH", "DELETE"]) expect(who(env, local, "/bank/sync", method)).toBe("server");
});

test("a server is one with an allowed name or a sign-in setting", () => {
  expect(who({ SKALLARY_ALLOWED_HOSTS: NAME }, local)).toBe("server");
  expect(who({ SKALLARY_ALLOWED_DEVICES: PHONE, SKALLARY_SIGN_IN_ME: ME }, local)).toBe("server");
});

test("one computer with no settings is the person using the app, sync included", () => {
  expect(who({}, local)).toBe("app");
  expect(who({}, local, "/bank/sync")).toBe("app");
});

describe("the settings", () => {
  test("none is null, and what is there is read", () => {
    expect(signIns({})).toBeNull();
    expect(signIns(env)).toEqual({ me: ME, partner: SAM });
    expect(signIns({ SKALLARY_ALLOWED_DEVICES: PHONE, SKALLARY_SIGN_IN_PARTNER: SAM })).toEqual({ me: null, partner: SAM });
  });

  test("quotes and angle brackets are not part of an address", () => {
    for (const bad of [`"${ME}"`, `'${ME}'`, `<${ME}>`, `alex@example.net>`, `al"ex@example.net`]) {
      expect(() => signIns({ ...env, SKALLARY_SIGN_IN_ME: bad }), bad).toThrow(/SKALLARY_SIGN_IN_ME/);
    }
  });

  test("bad settings stop the start and the message never holds the address", () => {
    for (const bad of [
      { SKALLARY_SIGN_IN_ME: ME },                                  // no device list
      { ...env, SKALLARY_SIGN_IN_ME: "" }, { ...env, SKALLARY_SIGN_IN_ME: "alex" },
      { ...env, SKALLARY_SIGN_IN_ME: `${ME},${SAM}` }, { ...env, SKALLARY_SIGN_IN_PARTNER: ME },
      { ...env, SKALLARY_SIGN_IN_ME: `${ME} ${SAM}` }, { ...env, SKALLARY_SIGN_IN_ME: "@example.net" },
      { ...env, SKALLARY_SIGN_IN_ME: "alex@" }, { ...env, SKALLARY_SIGN_IN_PARTNER: "a@b@example.net" },
      { ...env, SKALLARY_SIGN_IN_PARTNER: " ALEX@example.net " },
    ]) {
      let said = "";
      try { signIns(bad); } catch (e) { said = (e as Error).message; }
      expect(said).toMatch(/SKALLARY_SIGN_IN_/);
      expect(said).not.toMatch(/@example\.net/);
      expect(() => makeWhoAsked(bad)).toThrow(said);
    }
  });
});
