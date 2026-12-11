import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePort } from "../server/security.js";

export type Probe = { answers: false } | { answers: true; sample: boolean };
export function startDecision(probe: Probe): "start" | "open-window" | "sample-in-the-way" {
  return !probe.answers ? "start" : probe.sample ? "sample-in-the-way" : "open-window";
}
export function missingSetup(exists: (path: string) => boolean): string | null {
  return exists("dist/index.html") && exists("node_modules/better-sqlite3/package.json")
    ? null : "Run npm run setup in this folder before starting Skallary.";
}

export interface AppStarter {
  exists: (path: string) => boolean;
  probe: (url: string) => Promise<Probe>;
  open: (url: string) => Promise<void>;
  start: () => Promise<unknown>;
}
/** The decision path is also exercised without a server or a database. */
export async function startApp(env: Record<string, string | undefined>, io: AppStarter): Promise<void> {
  const missing = missingSetup(io.exists);
  if (missing) throw new Error(missing);
  const url = `http://127.0.0.1:${resolvePort(env)}`;
  const decision = startDecision(await io.probe(url));
  if (decision === "sample-in-the-way") throw new Error("The sample app is answering on your app's port, so nothing was opened. Close it and start the app again.");
  if (decision === "open-window") await io.open(url);
  else await io.start();
}

async function main(): Promise<void> {
  await startApp(process.env, {
    exists: existsSync,
    probe: async (url) => {
      let response: Response;
      try { response = await fetch(`${url}/api/instance`, { signal: AbortSignal.timeout(2000) }); }
      catch { return { answers: false }; }
      const body: unknown = response.ok ? await response.json().catch(() => null) : null;
      if (!body || typeof body !== "object" || !("sample" in body) || typeof body.sample !== "boolean") {
        throw new Error("Something other than Skallary answers on your app's port. Close it and start the app again.");
      }
      return { answers: true, sample: body.sample };
    },
    open: async (url) => {
      const response = await fetch(`${url}/api/open-window`, { method: "POST", signal: AbortSignal.timeout(2000) });
      if (!response.ok) throw new Error(`Could not open the app's window. Open ${url} in your browser.`);
    },
    start: () => import("../server/index.js"),
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
