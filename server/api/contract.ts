import type { Express } from "express";

export const API_VERSION = 1;
export type Method = "GET" | "POST" | "PUT" | "DELETE";
export interface ApiRoute { method: Method; path: string }
/** Promised not to disappear or lose a field without API_VERSION going up. */
export const STABLE_ROUTES: ApiRoute[] = [
  { method: "GET", path: "/account-balance-readings" },
  { method: "GET", path: "/account-balances" },
  { method: "GET", path: "/accounts" },
  { method: "GET", path: "/accounts/manage" },
  { method: "GET", path: "/categorizations" },
  { method: "GET", path: "/category-mappings" },
  { method: "GET", path: "/category-settings" },
  { method: "GET", path: "/goal-links" },
  { method: "GET", path: "/goals" },
  { method: "GET", path: "/holiday-calendars" },
  { method: "GET", path: "/holidays" },
  { method: "GET", path: "/instance" },
  { method: "GET", path: "/maaser-marks" },
  { method: "GET", path: "/merchant-renames" },
  { method: "GET", path: "/merchant-suggestion-dismissals" },
  { method: "GET", path: "/mortgage-rates" },
  { method: "GET", path: "/plans" },
  { method: "GET", path: "/plans/:id" },
  { method: "GET", path: "/plans/:planId/budget-extras" },
  { method: "GET", path: "/plans/:planId/budget-lines" },
  { method: "GET", path: "/plans/:planId/budget-notes" },
  { method: "GET", path: "/plans/:planId/data-quality-flags" },
  { method: "GET", path: "/plans/:planId/lines/:line/suggestion" },
  { method: "GET", path: "/plans/:planId/scenarios" },
  { method: "GET", path: "/plans/:planId/setup" },
  { method: "GET", path: "/plans/:planId/snapshots" },
  { method: "GET", path: "/plans/:planId/what-ifs" },
  { method: "GET", path: "/recurring-choices" },
  { method: "GET", path: "/rules" },
  { method: "GET", path: "/scenarios/:id" },
  { method: "GET", path: "/scenarios/:id/what-if" },
  { method: "GET", path: "/settings/backups" },
  { method: "GET", path: "/settings/bank-grace" },
  { method: "GET", path: "/settings/charity-pot" },
  { method: "GET", path: "/settings/guide" },
  { method: "GET", path: "/settings/household" },
  { method: "GET", path: "/settings/include-partner" },
  { method: "GET", path: "/settings/launch-browser" },
  { method: "GET", path: "/settings/lifestyle-groups" },
  { method: "GET", path: "/settings/maaser-floor" },
  { method: "GET", path: "/settings/salary" },
  { method: "GET", path: "/settings/seed" },
  { method: "GET", path: "/settings/setup-progress" },
  { method: "GET", path: "/settings/starter-filing" },
  { method: "GET", path: "/settings/tax" },
  { method: "GET", path: "/settings/theme" },
  { method: "GET", path: "/settings/zelle-names" },
  { method: "GET", path: "/trailing" },
  { method: "GET", path: "/transaction-adjustments" },
  { method: "GET", path: "/transaction-notes" },
  { method: "GET", path: "/transactions" },
  { method: "GET", path: "/transactions/uncategorized" },
  { method: "GET", path: "/wishlist" },
  { method: "GET", path: "/yearly/bills" },
  { method: "GET", path: "/yearly/bills/:id/charges" },
  { method: "GET", path: "/yearly/heads-up" },
  { method: "GET", path: "/yearly/occurrences" },
  { method: "GET", path: "/yearly/proposals" },
  { method: "GET", path: "/yearly/raises" },
  { method: "GET", path: "/bank/status" },
  { method: "POST", path: "/categorizations" },
  { method: "POST", path: "/settings/maaser-floor" },
  { method: "POST", path: "/bank/sync" },
  { method: "POST", path: "/wishlist" },
  { method: "POST", path: "/accounts/:id/maaser-pot" },
  { method: "POST", path: "/plans/:planId/lines/:line/change" },
  { method: "POST", path: "/plans/:planId/what-ifs" },
  { method: "PUT", path: "/scenarios/:id/what-if" },
  { method: "PUT", path: "/recurring-choices" },
  { method: "DELETE", path: "/recurring-choices" },
];
export const INTERNAL_READ_ROUTES: ApiRoute[] = [
  { method: "GET", path: "/health" }, // The page's heartbeat.
  { method: "GET", path: "/simplefin/status" }, // Compatibility alias; /bank/status is stable.
];

// Express 5 layers expose matching as well as their nested stack. Keep these private
// structural types narrow; the public input remains the assembled Express app.
interface Layer {
  route?: { path: string | string[]; methods: Record<string, boolean> };
  handle?: { stack?: Layer[] };
  path?: string;
  match(path: string): boolean;
}
export function registeredRoutes(app: Express): ApiRoute[] {
  const found = new Map<string, ApiRoute>();
  const walk = (stack: Layer[]): void => {
    for (const layer of stack) {
      if (layer.route) {
        for (const path of [layer.route.path].flat()) {
          for (const method of ["GET", "POST", "PUT", "DELETE"] as const) {
            if (layer.route.methods[method.toLowerCase()]) found.set(`${method} ${path}`, { method, path });
          }
        }
      } else if (layer.handle?.stack) walk(layer.handle.stack);
    }
  };
  const stack = app.router.stack.filter((layer): layer is typeof layer & Layer => typeof Reflect.get(layer, "match") === "function");
  for (const layer of stack) {
    if (layer.handle?.stack && layer.match("/api/x") && layer.path === "/api") walk(layer.handle.stack);
    else if (layer.route) {
      const paths = [layer.route.path].flat().filter(path => typeof path === "string" && path.startsWith("/api/"));
      if (paths.length) walk([{ ...layer, route: { ...layer.route, path: paths.map(path => path.slice(4)) } }]);
    }
  }
  return [...found.values()];
}
export function routeShape(path: string): string { return path.replace(/:[^/]+/g, ":*"); }
export type Shape = "value" | { array: Shape | "empty" } | { object: Record<string, Shape> };
export function shapeOf(value: unknown): Shape {
  if (Array.isArray(value)) return { array: value.length ? shapeOf(value[0]) : "empty" };
  if (value !== null && typeof value === "object") return { object: Object.fromEntries(Object.entries(value).map(([key, v]) => [key, shapeOf(v)])) };
  return "value";
}
export function lostFields(promised: Shape, actual: Shape): string[] {
  const walk = (p: Shape, a: Shape, path: string): string[] => {
    if (p === "value") return [];
    if ("array" in p) {
      if (a === "value" || !("array" in a)) return [path];
      if (p.array === "empty" || a.array === "empty") return [];
      return walk(p.array, a.array, `${path}[]`);
    }
    if (a === "value" || !("object" in a)) return [path];
    return Object.entries(p.object).flatMap(([key, value]) => {
      const child = path ? `${path}.${key}` : key;
      return Object.prototype.hasOwnProperty.call(a.object, key) ? walk(value, a.object[key], child) : [child];
    });
  };
  return walk(promised, actual, "");
}
