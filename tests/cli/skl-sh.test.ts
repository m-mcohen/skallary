// The extensionless skl script, for Git Bash: there, skl.cmd is not found by its bare name.
// Run through Git Bash itself, both as ./skl and by name from PATH. Skipped only where no bash
// is found. On Windows the bash on PATH can be WSL's, which cannot run this checkout's node, so
// Git's own bash is looked up next to git.exe.
import { describe, expect, test } from "vitest";
import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

const REPO = resolve(__dirname, "..", "..");

function findBash(): string | null {
  if (process.platform !== "win32") return existsSync("/bin/bash") ? "/bin/bash" : null;
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const candidates = [
    ...dirs.filter((d) => existsSync(join(d, "git.exe"))).flatMap((d) => [join(dirname(d), "bin", "bash.exe"), join(dirname(dirname(d)), "bin", "bash.exe")]),
    join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe"),
  ];
  return candidates.find((c) => existsSync(c)) ?? null;
}
const bash = findBash();

/** Runs a bash script; resolves with the exit code and output, never rejects on a non-zero exit. */
const runBash = (script: string, args: string[], cwd: string, env: Record<string, string> = {}) =>
  new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
    execFile(bash!, ["-c", script, "skl-test", ...args], { cwd, encoding: "utf8", env: { ...process.env, SKALLARY_SAMPLE: "", ...env } }, (err, stdout, stderr) => {
      done({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
// Inside bash: turn a Windows folder into bash's own form (Git Bash has cygpath; elsewhere it is already one).
const ADD_TO_PATH = 'p=$(cygpath -u "$1" 2>/dev/null || printf %s "$1"); PATH="$p:$PATH"; shift;';

describe.skipIf(!bash)("skl in Git Bash", () => {
  test("bash ./skl help lists the commands", async () => {
    const r = await runBash("./skl help", [], REPO);
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('skl spending ["<line>"] [--year YYYY] [--plan "<name>"]');
  });

  test("by its bare name from PATH, from another folder, with the exit code passed on", async () => {
    const elsewhere = mkdtempSync(join(tmpdir(), "skl-sh-"));
    const ok = await runBash(`${ADD_TO_PATH} skl help`, [REPO], elsewhere);
    expect(ok.code).toBe(0);
    expect(ok.stdout).toContain("skl spending");
    const refused = await runBash(`${ADD_TO_PATH} skl no-such-command`, [REPO], elsewhere);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain("Running-app commands use the open app.");
  });

  test.skipIf(process.platform !== "win32")("with no words, the real cmd.exe runs Start.cmd from a folder whose path has a space and an &", async () => {
    // A copy of the script beside a stand-in Start.cmd that only echoes, so the real app never
    // starts. cmd keeps a quoted path whole only when it has none of & ( ) and the like, so a
    // path handed to it from this folder would be split at the space.
    const folder = join(mkdtempSync(join(tmpdir(), "skl-sh-")), "Bills & Budget");
    mkdirSync(folder);
    copyFileSync(join(REPO, "skl"), join(folder, "skl"));
    writeFileSync(join(folder, "Start.cmd"), "@echo off\r\necho stand-in Start.cmd ran\r\n");
    // Run from another folder, by the script's full path, as PATH would.
    const r = await runBash('"$1"', [folder.replace(/\\/g, "/") + "/skl"], REPO);
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe("stand-in Start.cmd ran");
  });

  test("with no words it opens the app for this system, or the sample in sample mode", async () => {
    // Stand-ins for node and cmd.exe that only say how they were called, so nothing opens.
    const fakes = mkdtempSync(join(tmpdir(), "skl-sh-fakes-"));
    for (const name of ["node", "cmd.exe"]) {
      const platform = name === "node" ? `if [ "$1" = "-p" ]; then echo "${process.platform}"; exit 0; fi\n` : "";
      writeFileSync(join(fakes, name), `#!/bin/sh\n${platform}echo "${name} $*"\necho "in $(pwd)"\n`, { mode: 0o755 });
    }
    const app = await runBash(`${ADD_TO_PATH} ./skl`, [fakes], REPO);
    expect(app.code).toBe(0);
    expect(app.stdout.split("\n")[0]).toBe(process.platform === "win32" ? "cmd.exe /c .\\Start.cmd" : "node --import tsx scripts/start-app.ts");
    const sample = await runBash(`${ADD_TO_PATH} ./skl`, [fakes], REPO, { SKALLARY_SAMPLE: "1" });
    expect(sample.code).toBe(0);
    expect(sample.stdout.split("\n")[0]).toBe("node --import tsx cli/finance.ts --open-sample");
  });
});
