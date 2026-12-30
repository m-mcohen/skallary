import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runAppVerb, renderHouseholdUsage, printHouseholdHelp } from "../../cli/app-verbs";
import { STANDARD_HOUSEHOLD_FEATURES as ON } from "../../src/domain/household-features";
let writes: { path: string; body: unknown }[];
let out: string[];
let fail = false;
const ctx = () => ({ base: "http://127.0.0.1:4357", dryRun: false, out: (s: string) => out.push(s) });
beforeEach(() => {
  writes = []; out = []; fail = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (fail) throw new Error("offline");
    const path = new URL(url).pathname;
    if (path === "/api/instance") return Response.json({ sample: false });
    if (init?.method === "PUT") { writes.push({ path, body: JSON.parse(String(init.body)) }); return new Response(null, { status: 204 }); }
    return Response.json(path.endsWith("page-layout") ? { hidden: [], order: {} } : ON);
  }));
});
afterEach(() => vi.unstubAllGlobals());
test("features off Goals delegates to the existing page choice", async () => {
  expect(await runAppVerb(["features", "off", "Goals and wish list"], ctx())).toBe(true);
  expect(writes).toEqual([{ path: "/api/settings/page-layout", body: { hidden: ["goals"], order: {} } }]);
});
test("feature dry-run says in plain words what would change and sends no mutation", async () => {
  await runAppVerb(["features", "off", "Tax estimate", "--dry-run"], { ...ctx(), dryRun: true });
  expect(writes).toEqual([]);
  expect(out.slice(-2)).toEqual(["This was a dry run, so nothing was changed.", "Without --dry-run, the result would be: Tax estimate is off. Saved data and figures are kept."]);
});
test("household Help filters optional commands and keeps recovery and core commands", () => {
  const usage = renderHouseholdUsage({ partner: false, charityPot: false, holidays: false, yearlyBills: false, taxEstimate: false, goals: false, whatif: false });
  for (const word of ["skl goal ", "skl wishlist ", "skl what-if ", "skl pot ", "--what-if"]) expect(usage).not.toContain(word);
  for (const word of ["skl features", "skl accounts", "skl spending", "skl forecast", "skl recurring"]) expect(usage).toContain(word);
});
test.each([true, false])("unfiltered Help keeps all commands when household cannot be asked: %s", async (readHousehold) => {
  fail = true;
  await printHouseholdHelp(ctx(), readHousehold);
  // One plain line says why every command is shown; the list follows it.
  expect(out[0]).toMatch(/^Every command is shown because .*skl help.*\.$/);
  expect(out.slice(1)).toEqual([renderHouseholdUsage({ ...ON, goals: true, whatif: true })]);
  for (const command of ["skl goal ", "skl wishlist ", "skl what-if ", "skl pot "]) expect(out.join("\n")).toContain(command);
  expect(writes).toEqual([]);
});

test.each(["offline", "wrong app"])("sample Help passes on its refusal: %s", async (reason) => {
  fail = reason === "offline";
  await expect(printHouseholdHelp({ ...ctx(), sample: true })).rejects.toThrow(reason === "offline" ? "The sample app is not running." : "That is not the sample app, so nothing was done.");
  expect(out).toEqual([]);
});
test("an unknown extra is named in the refusal, then the list hint", async () => {
  await expect(runAppVerb(["features", "on", "Bogus"], ctx())).rejects.toThrow('There is no extra called "Bogus". Run skl features list, or skl features on|off "<extra>".');
  expect(writes).toEqual([]);
});
test("features list --json prints each extra and whether it is on", async () => {
  await runAppVerb(["features", "list", "--json"], ctx());
  const extras = JSON.parse(out.join("\n"));
  expect(extras).toContainEqual({ id: "partner", name: "Partner", on: true });
  expect(extras).toHaveLength(7);
});
test("the screens call it Set-aside pot; skl keeps the name Charity pot and accepts either", async () => {
  await runAppVerb(["features", "list"], ctx());
  expect(out).toContain("Charity pot: on");
  expect(out.join("\n")).not.toContain("Set-aside pot");
  await runAppVerb(["features", "off", "Set-aside pot"], ctx());
  await runAppVerb(["features", "off", "Charity pot"], ctx());
  expect(writes.map((w) => (w.body as { charityPot: boolean }).charityPot)).toEqual([false, false]);
  expect(out.at(-1)).toBe("Charity pot is off. Saved data and figures are kept.");
});
