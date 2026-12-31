// Who a request comes from, for the change history. The HTTPS proxy says who signed in; when that is
// missing or does not match exactly, the answer is "unknown", never a guess. An address stays in here:
// callers get a code, and no message holds it.
import type { Request } from "express";
import type { Who } from "../src/domain/history.js";
import { allowedDevices, allowedHosts, cameThroughProxy } from "./security.js";

type Env = Record<string, string | undefined>;

function signIn(env: Env, name: string): string | null {
  const address = env[name]?.trim().toLowerCase();
  if (address === undefined) return null;
  if (!/^[^\s,@"'<>]+@[^\s,@"'<>]+$/.test(address)) {
    throw new Error(`${name} takes one sign-in address, such as name@host, with no spaces, commas, quotes or brackets.`);
  }
  return address;
}

/**
 * SKALLARY_SIGN_IN_ME and SKALLARY_SIGN_IN_PARTNER: what each person signs in to the proxy as (README).
 * Null when neither is set. A setting that is wrong stops the start.
 */
export function signIns(env: Env): { me: string | null; partner: string | null } | null {
  const me = signIn(env, "SKALLARY_SIGN_IN_ME");
  const partner = signIn(env, "SKALLARY_SIGN_IN_PARTNER");
  if (me === null && partner === null) return null;
  if (allowedDevices(env) === null) {
    throw new Error("SKALLARY_SIGN_IN_ME and SKALLARY_SIGN_IN_PARTNER need the device list in SKALLARY_ALLOWED_DEVICES.");
  }
  if (me === partner) {
    throw new Error("SKALLARY_SIGN_IN_ME and SKALLARY_SIGN_IN_PARTNER must be two different addresses.");
  }
  return { me, partner };
}

/**
 * Reads the settings once, then tells each request's person. Mounted at /api, so `req.path` has no /api.
 * The proxy writes Tailscale-User-Login itself; it is believed only on what came through the proxy.
 */
export function makeWhoAsked(env: Env): (req: Request) => Who {
  const people = signIns(env);
  const onServer = allowedHosts(env).length > 0 || people !== null;
  return (req) => {
    if (!onServer) return "app";
    if (!cameThroughProxy(req)) {
      // The server itself asked: its bank sync runs by itself.
      return req.method === "POST" && /^\/(bank|simplefin)\/sync\/?$/i.test(req.path) ? "auto" : "server";
    }
    const header = req.headers["tailscale-user-login"];
    if (!people || typeof header !== "string") return "unknown";
    const login = header.trim().toLowerCase();
    if (login === people.me) return "me";
    return login === people.partner ? "partner" : "unknown";
  };
}
