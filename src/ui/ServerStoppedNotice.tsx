// src/ui/ServerStoppedNotice.tsx
//
// Shown over the page when the server has stopped itself (server/idleStop.ts) while this page
// was still open, for instance a browser tab that woke from sleep. Nothing on the page can work
// until the app is opened again, so the notice cannot be closed; it goes away by itself if the
// server answers again (src/ui/lib/heartbeat.ts).
import { useSyncExternalStore } from "react";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { onServerStoppedChange, reopenInstruction, serverReplaced, serverStopped } from "./lib/heartbeat";

/** Used only if the server never answered: the page cannot know which system, or which sample, it runs on. */
export const NEUTRAL_REOPEN = "Open it again the same way you opened it before.";

export function serverStoppedMessage(_sample?: boolean): string {
  // The server's own words, kept from before it stopped (they name the right file for this system and
  // for the filled or walk-through sample); otherwise no file is named, because the page cannot know it.
  const reopen = reopenInstruction() ?? NEUTRAL_REOPEN;
  return `Skallary has stopped because no window was open for a while. ${reopen}`;
}

/** What a page says when Start-Sample.cmd has rebuilt the sample under it. */
export const SAMPLE_REPLACED_MESSAGE = "The sample was started again in a new tab. Close this tab and use the new one.";

export function ServerStoppedNotice({ sample }: { sample: boolean }) {
  const stopped = useSyncExternalStore(onServerStoppedChange, serverStopped);
  const replaced = useSyncExternalStore(onServerStoppedChange, serverReplaced);
  // No onOpenChange: Escape and clicks outside leave it open.
  return (
    <AlertDialog open={stopped || replaced}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{replaced ? "This tab is out of date" : "Skallary is not running"}</AlertDialogTitle>
          <AlertDialogDescription>{replaced ? SAMPLE_REPLACED_MESSAGE : serverStoppedMessage(sample)}</AlertDialogDescription>
        </AlertDialogHeader>
      </AlertDialogContent>
    </AlertDialog>
  );
}
