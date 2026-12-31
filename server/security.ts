import { isIP } from "node:net";
import type { NextFunction, Request, Response } from "express";


export const DEFAULT_PORT = 4321;

/**
 * FINANCE_PORT lets a second instance (a build lane on a database copy) run
 * beside the live app. Anything that is not a whole number from 1024 to 65535
 * falls back to the default, so a typo can never bind NaN or a privileged port.
 */
export function resolvePort(env: Record<string, string | undefined>): number {
  const raw = env.FINANCE_PORT;
  if (!raw || !/^\d+$/.test(raw)) return DEFAULT_PORT;
  const n = Number(raw);
  return n >= 1024 && n <= 65535 ? n : DEFAULT_PORT;
}

export const PORT = resolvePort(process.env);

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * SKALLARY_ALLOWED_HOSTS: the full names, separated by commas, under which an HTTPS proxy on this
 * same computer may pass requests on (README, "Running it on a home server"). Empty by default. The
 * server itself still listens on 127.0.0.1 only. A name that is not plain and complete stops the start.
 */
export function allowedHosts(env: Record<string, string | undefined>): string[] {
  const names = (env.SKALLARY_ALLOWED_HOSTS ?? "").split(",").map((name) => name.trim().toLowerCase()).filter(Boolean);
  for (const name of names) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*$/.test(name)) {
      throw new Error("SKALLARY_ALLOWED_HOSTS takes full names such as money.example.net, separated by commas, with no https:// and no port.");
    }
  }
  return names;
}

/**
 * SKALLARY_ALLOWED_DEVICES: the addresses, separated by commas, of the only devices the proxy may pass
 * on (README). Null when it is not set: then everyone the proxy lets in is served. The proxy must write
 * X-Forwarded-For itself and drop what the device sent, as Tailscale Serve does. A list that is empty
 * or holds anything but addresses stops the start.
 */
export function allowedDevices(env: Record<string, string | undefined>): string[] | null {
  if (env.SKALLARY_ALLOWED_DEVICES === undefined) return null;
  const addresses = env.SKALLARY_ALLOWED_DEVICES.split(",").map((address) => address.trim().toLowerCase()).filter(Boolean);
  if (addresses.length === 0 || addresses.some((address) => isIP(address) === 0)) {
    throw new Error("SKALLARY_ALLOWED_DEVICES takes the addresses of your own devices, such as 100.64.0.7, separated by commas.");
  }
  return addresses;
}

/** Whether the request names this computer itself: 127.0.0.1 or localhost, on the port it came in on. */
function namesThisComputer(req: Request): boolean {
  const port = req.socket.localPort;
  const host = req.headers.host?.toLowerCase();
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

/** Whether a proxy passed the request on: it asks for another name, or carries what a proxy adds. */
export function cameThroughProxy(req: Request): boolean {
  return !namesThisComputer(req) || req.headers["x-forwarded-for"] !== undefined || req.headers["x-forwarded-host"] !== undefined;
}

/**
 * Require the local address, or exactly one of the allowed names, even on reads and requests without an
 * Origin. With a list of devices, everything that came through the proxy must also come from one of them,
 * whichever name it asks for.
 */
export function makeOriginGuard(allowed: readonly string[], devices: readonly string[] | null = null) {
  return function originGuard(req: Request, res: Response, next: NextFunction): void {
    const host = req.headers.host?.toLowerCase();

    // Validate Host on every method to protect against DNS rebinding.
    const local = namesThisComputer(req);
    if (!local && (host === undefined || !allowed.includes(host))) {
      res.status(403).json({ ok: false, error: "forbidden origin" });
      return;
    }

    const from = req.headers["x-forwarded-for"];
    if (devices && cameThroughProxy(req) && (typeof from !== "string" || !devices.includes(from.toLowerCase()))) {
      res.status(403).json({ ok: false, error: "this device is not on the list" });
      return;
    }

    const origin = req.headers.origin;
    const own = `${local ? "http" : "https"}://${host}`;
    const wrongWriteOrigin = !READ_METHODS.has(req.method) && origin !== undefined && origin !== own;
    if (req.headers["sec-fetch-site"] === "cross-site" || wrongWriteOrigin) {
      res.status(403).json({ ok: false, error: "forbidden origin" });
      return;
    }

    next();
  };
}

/** The guard with no allowed names: this computer only. */
export const originGuard = makeOriginGuard([]);
