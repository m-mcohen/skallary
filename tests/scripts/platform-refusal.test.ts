import { expect, test } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test.each(["install-hooks.mjs", "publish-check.mjs"])("%s refuses off Windows before doing any work", file => {
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", `import cp from "node:child_process"; import { syncBuiltinESMExports } from "node:module"; cp.spawnSync = () => { throw Error("No git commands allowed in this test"); }; syncBuiltinESMExports(); Object.defineProperty(process, "platform", { value: "linux" }); await import("./scripts/${file}");`], { encoding: "utf8", env: { ...process.env, LOCALAPPDATA: mkdtempSync(join(tmpdir(), "skl-maintenance-")) } });
  expect(result.status).toBe(2);
  expect(result.stderr.trim()).toBe("This maintenance tool requires Windows and LOCALAPPDATA. No files were changed.");
});

test("the Python backup script refuses off Windows before opening a database", () => {
  // Python installs as python on Windows and as python3 on a Mac and Linux.
  const result = spawnSync(process.platform === "win32" ? "python" : "python3", ["-c", 'import sys, runpy; sys.platform = "linux"; runpy.run_path("scripts/backup-db.py", run_name="__main__")'], { encoding: "utf8", env: { ...process.env, LOCALAPPDATA: mkdtempSync(join(tmpdir(), "skl-maintenance-")) } });
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toBe("This backup tool requires Windows and LOCALAPPDATA. No files were changed.");
});
