// src/ui/yearly/TakeOutChoice.tsx -- the "lower the monthly budget" choice under a new yearly bill, shared by
// a suggestion's card and the Add a yearly bill form. Ticked, the bill's monthly share comes out of its line's
// every-month amount, so a line that was already covering the bill does not count it twice. A question mark
// beside it explains when to untick it. When the share is larger than the line, the box is off and says why.
import { CircleHelpIcon } from "lucide-react";
import { useId } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { formatCents } from "../../domain/money";

export default function TakeOutChoice({ line, shareCents, roomCents, checked, onChange }: {
  /** The budget line the bill is on. */
  line: string;
  /** The bill's share of a month: what would come out of the line. */
  shareCents: number;
  /** The line's every-month amount now. */
  roomCents: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  const tooBig = shareCents > roomCents;
  const words = `Also lower the monthly budget for ${line} by ${formatCents(shareCents)} so this bill isn't counted twice`;
  return (
    <div className="flex items-start gap-2 text-sm">
      <Checkbox id={id} checked={checked && !tooBig} disabled={tooBig} onCheckedChange={(c) => onChange(c === true)} aria-describedby={`${id}-effect`} />
      <div className="flex flex-col">
        <label htmlFor={id}>{words}</label>
        <span id={`${id}-effect`} className="text-xs text-muted-foreground">
          {tooBig
            ? `${line} budgets ${formatCents(roomCents)} a month, less than the bill's ${formatCents(shareCents)} share, so it stays as it is.`
            : `${line} every month: ${formatCents(roomCents)} now, ${formatCents(checked ? roomCents - shareCents : roomCents)} after.`}
        </span>
      </div>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            aria-label="When to lower the monthly budget"
            className="mt-0.5 shrink-0 rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <CircleHelpIcon aria-hidden="true" className="size-4" />
          </TooltipTrigger>
          <TooltipContent side="top" className="block max-w-72 text-left leading-relaxed">
            Leave this ticked if the monthly budget for {line} already covered this bill, so the year does not count it twice.
            Untick it if {line} also pays for other things every month. For example, you shop at a store every week and
            also pay it a yearly membership: the weekly shopping still needs its monthly budget.
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}
