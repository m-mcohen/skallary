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
import { onServerStoppedChange, serverStopped } from "./lib/heartbeat";

export function serverStoppedMessage(sample: boolean): string {
  const reopen = sample ? "Open it again with Start-Sample.cmd." : "Open it again from the Start menu.";
  return `Skallary has stopped because no window was open for a while. ${reopen}`;
}

export function ServerStoppedNotice({ sample }: { sample: boolean }) {
  const stopped = useSyncExternalStore(onServerStoppedChange, serverStopped);
  // No onOpenChange: Escape and clicks outside leave it open.
  return (
    <AlertDialog open={stopped}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Skallary is not running</AlertDialogTitle>
          <AlertDialogDescription>{serverStoppedMessage(sample)}</AlertDialogDescription>
        </AlertDialogHeader>
      </AlertDialogContent>
    </AlertDialog>
  );
}
