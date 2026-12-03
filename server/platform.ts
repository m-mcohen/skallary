import { spawn } from "node:child_process";
export interface Command { command: string; args: string[] }
/** Targets stay in one argument; no shell interprets folder names. */
export function openFolderCommand(folder: string, platform: NodeJS.Platform = process.platform): Command {
  return { command: platform === "win32" ? "explorer.exe" : platform === "darwin" ? "open" : "xdg-open", args: [folder] };
}
export function openUrlCommand(url: string, platform: NodeJS.Platform = process.platform): Command {
  return platform === "win32" ? { command: "cmd", args: ["/c", "start", "", url] } : openFolderCommand(url, platform);
}
/** Best effort: a missing desktop opener must not interrupt the server. */
export function openFolder(folder: string, platform: NodeJS.Platform = process.platform): void {
  if (process.env.NODE_ENV === "test" || process.env.FINANCE_NO_OPEN) return;
  const command = openFolderCommand(folder, platform);
  try {
    const child = spawn(command.command, command.args, { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
  } catch {
    // The folder path remains on the screen for manual opening.
  }
}
