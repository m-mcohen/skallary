import { spawn, type SpawnOptions } from "node:child_process";
export interface Command { command: string; args: string[] }
/** Targets stay in one argument; no shell interprets folder names. */
export function openFolderCommand(folder: string, platform: NodeJS.Platform = process.platform): Command {
  return { command: platform === "win32" ? "explorer.exe" : platform === "darwin" ? "open" : "xdg-open", args: [folder] };
}
export function openUrlCommand(url: string, platform: NodeJS.Platform = process.platform): Command {
  return platform === "win32" ? { command: "cmd", args: ["/c", "start", "", url] } : openFolderCommand(url, platform);
}
/** Explorer can exit 1 after opening a folder; its spawn is the success signal. */
function runOpener(command: Command, failure: string, options: SpawnOptions = { detached: true, stdio: "ignore" }): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(command.command, command.args, options);
      child.once("error", () => reject(new Error(failure)));
      if (command.command === "explorer.exe") {
        child.once("spawn", () => { child.unref(); resolve(); });
      } else child.once("exit", code => code === 0 ? resolve() : reject(new Error(failure)));
    } catch { reject(new Error(failure)); }
  });
}
export function openFolder(folder: string, platform: NodeJS.Platform = process.platform): Promise<void> {
  return runOpener(openFolderCommand(folder, platform), "Could not open the folder; the path is shown on this screen.");
}
export function openSampleUrl(platform: NodeJS.Platform = process.platform): Promise<void> {
  return runOpener(openUrlCommand("http://127.0.0.1:4330", platform), "Could not open the sample. Open http://127.0.0.1:4330 in your browser.", { stdio: "ignore", windowsHide: true });
}

export function sampleStartFile(platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" ? "Start-Sample.cmd" : "start-sample.sh";
}
