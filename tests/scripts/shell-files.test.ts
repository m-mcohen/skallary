import { test, expect } from "vitest";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const files = ["start.sh", "start-sample.sh", "skl", "bin/skl", "bin/skallary"];
const candidate = process.platform === "win32" ? "C:/Program Files/Git/usr/bin/sh.exe" : "/bin/sh";
const sh = spawnSync(candidate, ["-c", "exit 0"]).status === 0 ? candidate : null;
const unix = (path: string) => path.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);

test("each shell file starts with #!/bin/sh and has no Windows line endings", () => {
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    expect(text.startsWith("#!/bin/sh\n"), file).toBe(true);
    expect(text, file).not.toContain("\r");
  }
});

// A copy of the folder that is not a git checkout has no staged modes to check.
const gitMode = (file: string) => { try { return execFileSync("git", ["ls-files", "-s", "--", file], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const staged = files.every(gitMode);
test.skipIf(!staged)("each shell file is runnable in git (requires orchestrator to stage new files with mode 100755)", () => {
  for (const file of files) expect(execFileSync("git", ["ls-files", "-s", "--", file], { encoding: "utf8" }), file).toMatch(/^100755 /);
});

test("each file a shell file runs exists, including the shared wrapper", () => {
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/node --import tsx ([\w/.-]+)/g)) expect(existsSync(match[1]), match[1]).toBe(true);
    for (const match of text.matchAll(/exec \.\/([\w/.-]+)/g)) expect(existsSync(match[1]), match[1]).toBe(true);
  }
  for (const file of ["bin/skl", "bin/skallary"]) expect(readFileSync(file, "utf8")).toContain('exec ./skl "$@"');
});

test("git keeps shell files with Unix line endings and the existing root wrapper stays available", () => {
  const text = readFileSync(".gitattributes", "utf8");
  for (const rule of ["*.sh text eol=lf", "bin/* text eol=lf", "skl text eol=lf"]) expect(text).toContain(rule);
  expect(existsSync("skl")).toBe(true);
  expect(existsSync("skallary")).toBe(false);
});

test.skipIf(!sh)("each shell file is valid sh", () => {
  for (const file of files) expect(spawnSync(sh!, ["-n", file]).status, file).toBe(0);
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "skl shell's & space-"));
  mkdirSync(join(root, "bin"));
  const tools = join(root, "tools");
  mkdirSync(tools);
  for (const file of files) {
    copyFileSync(resolve(file), join(root, file));
    // Windows has no executable permission; this also makes the fixture runnable on Unix.
    if (process.platform !== "win32") execFileSync("chmod", ["+x", join(root, file)]);
  }
  writeFileSync(join(tools, "node"), '#!/bin/sh\nif [ "$1" = "-p" ]; then if [ "$2" = "process.platform" ]; then echo "$TEST_PLATFORM"; else "$TEST_NODE_EXE" -e \'Object.defineProperty(process.versions, "node", {value: process.env.TEST_NODE_VERSION || "22.0.0"}); console.log(eval(process.argv[1]));\' "$2"; fi; exit 0; fi\nprintf "CWD=<%s>\\n" "$PWD"\nprintf "ARG=<%s>\\n" "$@"\nexit 23\n', { mode: 0o755 });
  writeFileSync(join(tools, "cmd.exe"), '#!/bin/sh\nprintf "WINDOWS=<%s>\\n" "$@"\nprintf "MSYS=<%s>\\n" "$MSYS2_ARG_CONV_EXCL"\nexit 23\n', { mode: 0o755 });
  return { root, tools };
}

test.skipIf(!sh).each(["win32", "darwin", "linux"].flatMap((platform) => ["skl", "bin/skl", "bin/skallary"].map((file) => [platform, file])))("wrappers preserve arguments, directory, sample mode and exit status: %s %s", (platform, file) => {
  const { root, tools } = fixture();
  for (const sample of ["", "1"]) {
    for (const args of [[], ["help", "space & apostrophe's", "--dry-run"]]) {
      const result = spawnSync(sh!, [unix(join(root, file)), ...args], {
        cwd: tmpdir(), encoding: "utf8",
        env: { ...process.env, PATH: `${unix(tools)}:/usr/bin:/bin`, TEST_NODE_EXE: process.execPath, TEST_PLATFORM: platform, SKALLARY_SAMPLE: sample },
      });
      expect(result.status, `${file} ${platform} ${sample} ${result.stderr}`).toBe(23);
      if (!args.length && !sample && platform === "win32") {
        expect(result.stdout).toContain("WINDOWS=</c>\nWINDOWS=<.\\Start.cmd>");
        expect(result.stdout).toContain("MSYS=<*>");
      } else {
        expect(result.stdout).toContain(`CWD=<${unix(root)}>`);
        expect(result.stdout).toContain("ARG=<--import>\nARG=<tsx>");
        expect(result.stdout).toContain(args.length ? "ARG=<cli/finance.ts>\nARG=<help>\nARG=<space & apostrophe's>\nARG=<--dry-run>"
          : sample ? "ARG=<cli/finance.ts>\nARG=<--open-sample>" : "ARG=<scripts/start-app.ts>");
      }
    }
  }
});

test.skipIf(!sh)("start wrappers forward options and explain a missing Node installation", () => {
  const { root, tools } = fixture();
  for (const [file, target] of [["start.sh", "start-app"], ["start-sample.sh", "start-sample"]]) {
    const result = spawnSync(sh!, [unix(join(root, file)), "--filled"], { encoding: "utf8", env: { ...process.env, PATH: `${unix(tools)}:/usr/bin:/bin`, TEST_NODE_EXE: process.execPath } });
    expect(result.status).toBe(23);
    expect(result.stdout).toContain(`ARG=<scripts/${target}.ts>\nARG=<--filled>`);
    const empty = join(root, "no-node");
    mkdirSync(empty, { recursive: true });
    writeFileSync(join(empty, "dirname"), '#!/bin/sh\necho "${1%/*}"\n', { mode: 0o755 });
    const missing = spawnSync(sh!, [unix(join(root, file))], { encoding: "utf8", env: { ...process.env, PATH: unix(empty) } });
    expect(missing.status).toBe(1);
    expect(missing.stdout).toContain("Node.js was not found. Install Node.js 22 or newer, then run this again.");
  }
});


test.skipIf(!sh).each(["start.sh", "start-sample.sh"])("%s requires Node 22 or newer before running a starter", file => {
  const { root, tools } = fixture();
  for (const version of ["18.20.0", "21.7.0", "22.0.0", "26.0.0"]) {
    const result = spawnSync(sh!, [unix(join(root, file))], { encoding: "utf8", env: { ...process.env, PATH: `${unix(tools)}:/usr/bin:/bin`, TEST_NODE_EXE: process.execPath, TEST_NODE_VERSION: version } });
    const supported = Number(version.split(".")[0]) >= 22;
    expect(result.status, version).toBe(supported ? 23 : 1);
    if (supported) expect(result.stdout).toContain("ARG=<--import>");
    else {
      expect(result.stdout).toContain("Skallary needs Node.js 22 or newer.");
      expect(result.stdout).not.toContain("ARG=<--import>");
    }
  }
});

test.skipIf(!sh).each(["skl", "bin/skl", "bin/skallary"])("%s explains missing Node with or without words and in sample mode", file => {
  const { root } = fixture();
  const empty = join(root, "no-node");
  mkdirSync(empty);
  writeFileSync(join(empty, "dirname"), '#!/bin/sh\necho "${1%/*}"\n', { mode: 0o755 });
  for (const sample of ["", "1"]) for (const args of [[], ["help"]]) {
    const result = spawnSync(sh!, [unix(join(root, file)), ...args], { encoding: "utf8", env: { ...process.env, PATH: unix(empty), SKALLARY_SAMPLE: sample } });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Node.js was not found. Install Node.js 22 or newer, then run this again.");
    expect(result.stderr).toBe("");
  }
});
