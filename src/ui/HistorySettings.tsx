// src/ui/HistorySettings.tsx -- Settings, History: who changed what, and when, newest first. Read only.
//
// App-specific UI wired to the history reads (server/api/historyRoutes.ts); built from the app's installed
// @shadcn card, select, button, alert and skeleton.
import { useCallback, useEffect, useRef, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

import { dayHeading, KIND_LABELS, lineText, whoLabel, type HistoryKind, type HistoryLine, type Who } from "../domain/history";
import { formatShortDate, localDateIso } from "../domain/period";
import { getHistoryUI, type HistoryAnswer } from "./lib/db-history";
import { useRefetchOnFocus } from "./lib/useRefetchOnFocus";

/** The person choices, in order. "me" also stands for "app": one person, before and after sign-ins were set. */
const PEOPLE: Who[] = ["me", "partner", "auto", "server", "unknown"];
const codesFor = (who: Who): Who[] => (who === "me" ? ["me", "app"] : [who]);

type Meta = Pick<HistoryAnswer, "people" | "household" | "missedAt">;
/** `pages`: how many reads make up `lines`, so a new read can cover the same ground. */
interface Shown { lines: HistoryLine[]; more: boolean; pages: number }

const lastId = (lines: HistoryLine[]): number => lines[lines.length - 1].id;

/** "4:10 PM" */
function clock(at: string): string {
  const d = new Date(at);
  const h = d.getHours();
  return `${((h + 11) % 12) + 1}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** A run of lines from one day. A clock moved back can make a day come twice, so a run is keyed by its first line. */
function byDay(lines: HistoryLine[], now: Date) {
  const days: { id: number; day: string; heading: string; lines: HistoryLine[] }[] = [];
  for (const line of lines) {
    const day = localDateIso(new Date(line.at));
    if (days[days.length - 1]?.day !== day) days.push({ id: line.id, day, heading: dayHeading(line.at, now), lines: [] });
    days[days.length - 1].lines.push(line);
  }
  return days;
}

function Filter({ label, value, options, onChange }: {
  label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void;
}) {
  return (
    <label className="flex w-full min-w-0 flex-col gap-1.5 text-sm font-medium sm:w-56">
      {label}
      <Select value={value} onValueChange={(v) => onChange(v as string)} items={options}>
        <SelectTrigger aria-label={label} className="w-full min-w-0">
          <SelectValue className="min-w-0">
            <span className="min-w-0 truncate">{options.find((o) => o.value === value)?.label}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value} className="*:first:min-w-0 *:first:shrink *:first:break-words *:first:whitespace-normal">
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

export default function HistorySettings() {
  const [person, setPerson] = useState<Who | "all">("all");
  const [kind, setKind] = useState<HistoryKind | "all">("all");
  const [meta, setMeta] = useState<Meta>({ people: [], household: null, missedAt: null });
  const [{ shown, failed }, setList] = useState<{ shown: Shown | null; failed: boolean }>({ shown: null, failed: false });
  // Only the answer to the newest request is used.
  const latest = useRef(0);
  const [olderBusy, setOlderBusy] = useState(false);

  const get = useCallback((before?: number) => getHistoryUI({
    who: person === "all" ? undefined : codesFor(person),
    kind: kind === "all" ? undefined : kind,
    before,
  }), [person, kind]);

  /** Reads this many pages from the newest, then replaces what is shown all at once. */
  const read = useCallback(async (pages: number) => {
    const ticket = ++latest.current;
    try {
      let answer = await get();
      let lines = answer.lines;
      let count = 1;
      while (count < pages && answer.more && ticket === latest.current) {
        answer = await get(lastId(lines));
        lines = [...lines, ...answer.lines];
        count++;
      }
      if (ticket !== latest.current) return;
      setMeta(answer);
      setList({ shown: { lines, more: answer.more, pages: count }, failed: false });
    } catch {
      // Lines already on screen stay as they are; with none, say that reading failed.
      if (ticket === latest.current) setList((s) => (s.shown ? s : { shown: null, failed: true }));
    }
  }, [get]);

  useEffect(() => {
    void read(1);
  }, [read]);

  // A read on focus would take over from the first read or from Show older, so it waits for those.
  const firstReadPending = !shown && !failed;
  useRefetchOnFocus(() => (firstReadPending || olderBusy ? undefined : read(shown?.pages ?? 1)));

  const showOlder = async () => {
    if (!shown || olderBusy) return;
    setOlderBusy(true);
    const ticket = ++latest.current;
    setList({ shown, failed: false });
    try {
      const answer = await get(lastId(shown.lines));
      if (ticket !== latest.current) return;
      setMeta(answer);
      setList({ shown: { lines: [...shown.lines, ...answer.lines], more: answer.more, pages: shown.pages + 1 }, failed: false });
    } catch {
      if (ticket === latest.current) setList({ shown, failed: true });
    }
    if (ticket === latest.current) setOlderBusy(false);
  };

  /** A new filter starts over: the lines of the old one are not shown under it. */
  const startOver = () => {
    setOlderBusy(false);
    setList({ shown: null, failed: false });
  };

  /** Repeats the read that failed: the first one when nothing is shown, otherwise Show older. */
  const retry = () => {
    if (shown) {
      void showOlder();
      return;
    }
    startOver();
    void read(1);
  };

  const { household } = meta;
  const personOptions = [
    { value: "all", label: "Everyone" },
    ...PEOPLE.filter((who) => meta.people.some((p) => p === who || (who === "me" && p === "app")))
      // "You" only when every line behind the choice was made on this computer.
      .map((who) => ({ value: who, label: whoLabel(who === "me" && !meta.people.includes("me") ? "app" : who, household) })),
  ];
  const kindOptions = [
    { value: "all", label: "Everything" },
    ...Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label })),
  ];
  const now = new Date();
  const missed = meta.missedAt;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div>
        <h2 className="font-heading text-base font-semibold">History</h2>
        <p className="text-sm text-muted-foreground">Who changed what, and when.</p>
      </div>
      {missed && (
        <Alert>
          <AlertDescription>
            Some changes could not be recorded. The last one was {formatShortDate(localDateIso(new Date(missed)), localDateIso(now))} at {clock(missed)}.
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-3">
        <Filter label="Person" value={person} options={personOptions} onChange={(v) => { if (v !== person) { startOver(); setPerson(v as Who | "all"); } }} />
        <Filter label="About" value={kind} options={kindOptions} onChange={(v) => { if (v !== kind) { startOver(); setKind(v as HistoryKind | "all"); } }} />
      </div>
      {!shown && !failed && (
        <div role="status" aria-label="Reading the history" className="flex flex-col gap-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}
      {shown && shown.lines.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {meta.people.length === 0 ? "Nothing yet. Changes show here from now on." : "No changes match."}
        </p>
      )}
      {shown && byDay(shown.lines, now).map(({ id, heading, lines }) => (
        <section key={id} className="flex flex-col gap-2">
          <h3 id={`history-${id}`} className="text-sm font-medium text-muted-foreground">{heading}</h3>
          <Card size="sm">
            <CardContent>
              <ul aria-labelledby={`history-${id}`} className="divide-y">
                {lines.map((line) => (
                  <li key={line.id} className="flex flex-wrap gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0 sm:flex-nowrap">
                    <span className="w-20 shrink-0 text-muted-foreground tabular-nums">{clock(line.at)}</span>
                    <span className="min-w-0 flex-1 font-medium break-words sm:w-32 sm:flex-none">{whoLabel(line.who, household)}</span>
                    <span className="w-full min-w-0 break-words sm:w-auto sm:flex-1">{lineText(line)}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </section>
      ))}
      {failed && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-destructive">History could not be read. Try again.</p>
          <Button size="sm" variant="outline" onClick={retry}>Try again</Button>
        </div>
      )}
      {shown?.more && (
        <div>
          <Button size="sm" variant="outline" className="data-disabled:opacity-50" disabled={olderBusy} focusableWhenDisabled
            onClick={() => void showOlder()}>
            Show older
          </Button>
        </div>
      )}
    </div>
  );
}
