import type { Express } from "express";

export const API_VERSION = 1;
export type Method = "GET" | "POST" | "PUT" | "DELETE";
export interface ApiRoute { method: Method; path: string }
/** Promised not to disappear or lose a field without API_VERSION going up. */
export const STABLE_ROUTES: ApiRoute[] = [
  { method: "GET", path: "/spending" },
  { method: "GET", path: "/forecast" },
  { method: "GET", path: "/what-if-check" },
  { method: "GET", path: "/merchant-spending" },
  { method: "GET", path: "/transaction-list" },
  { method: "GET", path: "/review" },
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
  { method: "GET", path: "/expected-charges" },
  { method: "GET", path: "/bank/status" },
  { method: "GET", path: "/settings/page-layout" },
  { method: "GET", path: "/settings/household-features" },
  { method: "GET", path: "/settings/dashboard-layout" },
  { method: "GET", path: "/settings/first-steps" },
  { method: "GET", path: "/first-steps" },
  { method: "GET", path: "/packs" },
  { method: "GET", path: "/packs/:id" },
  { method: "GET", path: "/packs/:id/preview" },
  { method: "GET", path: "/charity-line" },
  { method: "POST", path: "/categorizations" },
  { method: "POST", path: "/review/file" },
  { method: "POST", path: "/settings/maaser-floor" },
  { method: "POST", path: "/bank/sync" },
  { method: "POST", path: "/wishlist" },
  { method: "POST", path: "/accounts/:id/maaser-pot" },
  { method: "POST", path: "/plans/:planId/lines/:line/change" },
  { method: "POST", path: "/plans/:planId/what-ifs" }, // Creation always has empty changes/rows; item fields are covered by saved reads.
  { method: "PUT", path: "/scenarios/:id/what-if" },
  { method: "PUT", path: "/recurring-choices" },
  { method: "DELETE", path: "/recurring-choices" },
  { method: "PUT", path: "/settings/page-layout" },
  { method: "PUT", path: "/settings/household-features" },
  { method: "PUT", path: "/settings/dashboard-layout" },
  { method: "PUT", path: "/settings/first-steps" },
  { method: "POST", path: "/packs/:id/apply" },
  { method: "POST", path: "/charity-line/stop" },
  // The HSA. The contract test runs these in this order, so the reads see an HSA that is on.
  { method: "PUT", path: "/pots/hsa" },
  { method: "PUT", path: "/pots/hsa/account" },
  { method: "PUT", path: "/pots/hsa/limits/:year" },
  { method: "PUT", path: "/pots/hsa/marks/:id" },
  { method: "GET", path: "/pots/hsa" },
  { method: "GET", path: "/pots/hsa/ledger" },
  { method: "GET", path: "/pots/hsa/marks" },
  { method: "DELETE", path: "/pots/hsa/marks/:id" },
  { method: "DELETE", path: "/pots/hsa/accounts/:id" },
];
export const INTERNAL_READ_ROUTES: ApiRoute[] = [
  { method: "GET", path: "/health" }, // The page's heartbeat.
  { method: "GET", path: "/simplefin/status" }, // Compatibility alias; /bank/status is stable.
  { method: "GET", path: "/history" }, // Settings, History.
  { method: "GET", path: "/history/names" }, // Who added and last changed a goal or what-if.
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
export type Shape = "string" | "number" | "boolean" | "null"
  | { array: Shape | "empty"; allowEmpty?: boolean } | { object: Record<string, Shape>; optional?: string[] }
  | { nullable: Shape } | { oneOf: Shape[] } | { map: Shape };
export function shapeOf(value: unknown): Shape {
  if (Array.isArray(value)) {
    const items = [...new Map(value.map(v => { const s = shapeOf(v); return [JSON.stringify(s), s]; })).values()];
    return { array: items.length === 0 ? "empty" : items.length === 1 ? items[0] : { oneOf: items } };
  }
  if (value !== null && typeof value === "object") return { object: Object.fromEntries(Object.entries(value).map(([key, v]) => [key, shapeOf(v)])) };
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return typeof value as "string" | "number" | "boolean";
  throw new Error("A response shape must be JSON.");
}
export function lostFields(promised: Shape, actual: Shape): string[] {
  const walk = (p: Shape, a: Shape, path: string): string[] => {
    if (typeof a !== "string" && "nullable" in a) return [...new Set([...walk(p, a.nullable, path), ...walk(p, "null", path)])];
    if (typeof p !== "string" && "nullable" in p) return a === "null" ? [] : walk(p.nullable, a, path);
    if (typeof a !== "string" && "oneOf" in a) return [...new Set(a.oneOf.flatMap(v => walk(p, v, path)))];
    if (typeof p !== "string" && "oneOf" in p) return p.oneOf.some(v => walk(v, a, path).length === 0) ? [] : [path];
    if (typeof p === "string") return p === a ? [] : [path];
    if (typeof a === "string") return [path];
    if ("map" in p && "map" in a) return walk(p.map, a.map, path + ".*");
    if ("map" in p) return "object" in a ? Object.entries(a.object).flatMap(([key, v]) => walk(p.map, v, path + "." + key)) : [path];
    if ("array" in p) {
      if (!("array" in a)) return [path];
      if (p.array === "empty") return [];
      if (a.array === "empty") return p.allowEmpty ? [] : [path];
      return walk(p.array, a.array, `${path}[]`);
    }
    if (!("object" in a)) return [path];
    return Object.entries(p.object).flatMap(([key, value]) => {
      const child = path ? `${path}.${key}` : key;
      return Object.prototype.hasOwnProperty.call(a.object, key) ? walk(value, a.object[key], child) : p.optional?.includes(key) ? [] : [child];
    });
  };
  return walk(promised, actual, "");
}

/** These answers keep computer-specific paths, but scripts must not depend on them. */
export const COMPUTER_FIELDS: Record<string, string[]> = {
  "GET /bank/status": ["setupTokenPath"],
  "GET /settings/backups": ["folder", "copyFolder"],
};
/** Fields whose keys are page groups or Dashboard sections the household chose to order. */
const ORDER_MAPS: Record<string, string> = {
  "GET /settings/page-layout": "order", "PUT /settings/page-layout": "order",
  "GET /settings/dashboard-layout": "cards", "PUT /settings/dashboard-layout": "cards",
};
/** Normalize only explicitly declared maps and excluded computer-specific fields. */
export function promisedShape(route: string, value: unknown): Shape {
  const shape = shapeOf(value);
  const orderField = ORDER_MAPS[route];
  if (orderField && typeof shape !== "string" && "object" in shape && shape.object[orderField]) {
    const promised: Shape = { map: { array: "string", allowEmpty: true } };
    if (lostFields(promised, shape.object[orderField]).length) throw new Error(`Map values changed: ${route}`);
    shape.object[orderField] = promised;
  }
  if (route === "GET /settings/backups" && typeof shape !== "string" && "object" in shape) {
    delete shape.object.error;
    const copy = shape.object.copyStatus;
    if (copy && typeof copy !== "string" && "object" in copy) {
      delete copy.object.folder;
      delete copy.object.error;
    }
  }
  if (route === "GET /category-mappings" || route === "GET /settings/bank-grace") {
    const promised: Shape = { map: route === "GET /category-mappings" ? "string" : "number" };
    if (lostFields(promised, shape).length) throw new Error(`Map values changed: ${route}`);
    return promised;
  }
  if (typeof shape !== "string" && "object" in shape) for (const key of COMPUTER_FIELDS[route] ?? []) delete shape.object[key];
  return shape;
}
