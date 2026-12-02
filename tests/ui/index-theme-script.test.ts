// @vitest-environment jsdom
// The little script in index.html runs before first paint. When the server has written its saved
// theme into the page, that theme wins over the browser's cached one, and "Match my computer"
// follows the computer's setting. Without it (dev), the cached choice is used.
import { readFileSync } from "node:fs";
import { beforeEach, expect, test, vi } from "vitest";

const html = readFileSync("index.html", "utf8");
const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];

function firstPaint(opts: { served: string | null; cached: string | null; osDark: boolean }): boolean {
  document.documentElement.classList.remove("dark");
  if (opts.served) document.documentElement.setAttribute("data-theme", opts.served);
  else document.documentElement.removeAttribute("data-theme");
  localStorage.clear();
  if (opts.cached) localStorage.setItem("finance_theme", opts.cached);
  vi.stubGlobal("matchMedia", () => ({ matches: opts.osDark }));
  new Function(script)();
  return document.documentElement.classList.contains("dark");
}

beforeEach(() => vi.unstubAllGlobals());

test("the served theme beats a different cached one", () => {
  expect(firstPaint({ served: "dark", cached: "light", osDark: false })).toBe(true);
  expect(firstPaint({ served: "light", cached: "dark", osDark: true })).toBe(false);
});

test("Match my computer follows the computer, even over a stale cached choice", () => {
  expect(firstPaint({ served: "system", cached: "light", osDark: true })).toBe(true);
  expect(firstPaint({ served: "system", cached: "dark", osDark: false })).toBe(false);
});

test("with no served theme (dev), the cached choice is used", () => {
  expect(firstPaint({ served: null, cached: "dark", osDark: false })).toBe(true);
  expect(firstPaint({ served: null, cached: null, osDark: true })).toBe(true);
});
