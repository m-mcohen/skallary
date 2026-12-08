// src/ui/PagesLayoutSettings.tsx -- Settings, Pages and layout. Which pages the sidebar shows, and in what order.
//
// Registries checked: searched for a sortable settings list with switches. The registry search tool
// was not configured in this worktree (it reported "@shadcn-studio" as unknown), so no registry item was
// compared. Used what the app already has: @shadcn/switch, card and button from src/components/ui, with
// @dnd-kit for the drag handle, the same way src/ui/WishlistSection.tsx and src/ui/wishlist/SortableWishRow.tsx
// do. Up and down buttons do the same as dragging, for the keyboard.
//
// Every change saves at once through the shared page layout store, so the sidebar follows it live.
import { useEffect, useState, type CSSProperties } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

import {
  ALWAYS_SHOWN, FIXED_PLACE, resetPageLayout, applyPageLayout, hidePage, pageMoveFrom, placePage, showPage, type PageLayout,
} from "../domain/page-layout";
import { PAGES, type PageGroup, type PageRef } from "../domain/pages";
import { useConfirm } from "./ConfirmDialog";
import { markLayoutOpenedUI } from "./lib/db-layout";
import { savePageLayout, usePageLayout } from "./lib/page-layout-store";
import HouseholdFeaturesSettings from "./HouseholdFeaturesSettings";

const GROUPS: { group: PageGroup; heading: string | null }[] = [
  { group: "record", heading: "Record" },
  { group: "plan", heading: "Plan" },
  { group: "model", heading: "Model" },
  { group: "other", heading: null },
];

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface RowProps {
  page: PageRef;
  shown: boolean;
  movable: boolean;
  /** Move buttons and the handle only show when the page has a neighbor to move past. */
  canMove: boolean;
  index: number;
  count: number;
  onToggle: (shown: boolean) => void;
  onMove: (toIndex: number) => void;
}

function PageRow({ page, shown, movable, canMove, index, count, onToggle, onMove }: RowProps) {
  const sortable = useSortable({ id: page.id, disabled: !movable || !canMove });
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = sortable;
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition: prefersReducedMotion() ? undefined : transition,
  };
  const always = ALWAYS_SHOWN.includes(page.id);
  return (
    <li
      ref={setNodeRef}
      style={style}
      data-page-row={page.id}
      className={"flex items-center gap-2 py-2 " + (isDragging ? "relative z-10 bg-muted" : "")}
    >
      <span className="flex w-6 justify-center">
        {movable && canMove && (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Drag to reorder ${page.label}`}
            className="cursor-grab touch-none rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing"
          >
            <GripVerticalIcon className="size-4" />
          </button>
        )}
      </span>
      <span className="min-w-0 flex-1 text-sm">{page.label}</span>
      {always && <span className="text-xs text-muted-foreground">Always shown</span>}
      {movable && canMove && (
        <span className="flex gap-1">
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${page.label} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
            <ArrowUpIcon />
          </Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${page.label} down`} disabled={index === count - 1} onClick={() => onMove(index + 1)}>
            <ArrowDownIcon />
          </Button>
        </span>
      )}
      <Switch checked={shown} disabled={always} onCheckedChange={onToggle} aria-label={`Show ${page.label}`} />
    </li>
  );
}

export default function PagesLayoutSettings({ onChanged }: { onChanged?: () => void }) {
  const layout = usePageLayout();
  const [error, setError] = useState<string | null>(null);
  // Opening this tab ticks the last first step. A failure is ignored: it is only a tick.
  useEffect(() => {
    markLayoutOpenedUI().catch(() => {});
  }, []);
  const confirm = useConfirm();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const { all, shown } = applyPageLayout(PAGES, layout);
  const shownIds = new Set(shown.map((p) => p.id));

  // Each change is given to the store as a function of the saved layout, so it always builds on the
  // current one (another window may have saved since this screen last drew). A move is said as "just
  // before" or "just after" the page it passed on this screen, so only that page moves.
  const save = (change: PageLayout | ((current: PageLayout) => PageLayout | string)) => {
    setError(null);
    savePageLayout(change).catch(() => setError("Could not save. Try again."));
  };

  const move = (id: string, toIndex: number) => {
    const moved = pageMoveFrom(layout, id, toIndex);
    if (moved) save((current) => placePage(current, id, moved));
  };

  const onDragEnd = (group: PageGroup, { active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = all.filter((p) => p.group === group && !FIXED_PLACE.includes(p.id)).map((p) => p.id);
    const to = ids.indexOf(String(over.id));
    if (to >= 0) move(String(active.id), to);
  };

  return (
    <div className="flex flex-col gap-4">
      {confirm.dialog}
      <div>
        <h2 className="font-heading text-base font-semibold">Pages and layout</h2>
        <p className="text-sm text-muted-foreground">
          Choose which pages show in the sidebar and in what order. A page you hide keeps all of its data, and a link to it still opens it.
          Pages stay in their own group.
        </p>
      </div>
      <HouseholdFeaturesSettings onChanged={onChanged} />
      {GROUPS.map(({ group, heading }) => {
        const rows = all.filter((p) => p.group === group);
        const movableIds = rows.filter((p) => !FIXED_PLACE.includes(p.id)).map((p) => p.id);
        return (
          <Card key={group}>
            <CardHeader>
              {heading !== null && <CardTitle className="text-base">{heading}</CardTitle>}
              {heading === null && <CardDescription>Settings and Help always stay at the end.</CardDescription>}
            </CardHeader>
            <CardContent>
              <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={(e) => onDragEnd(group, e)}>
                <SortableContext items={movableIds} strategy={verticalListSortingStrategy}>
                  <ul className="flex flex-col divide-y" aria-label={heading ?? "Other pages"}>
                    {rows.map((page) => {
                      const movable = !FIXED_PLACE.includes(page.id);
                      return (
                        <PageRow
                          key={page.id}
                          page={page}
                          shown={shownIds.has(page.id)}
                          movable={movable}
                          canMove={movableIds.length > 1}
                          index={movableIds.indexOf(page.id)}
                          count={movableIds.length}
                          onToggle={(on) => save((current) => (on ? showPage(current, page.id) : hidePage(current, page.id)))}
                          onMove={(toIndex) => move(page.id, toIndex)}
                        />
                      );
                    })}
                  </ul>
                </SortableContext>
              </DndContext>
            </CardContent>
          </Card>
        );
      })}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <p className="text-sm text-muted-foreground">Put everything back resets pages and their order. All seven feature choices above stay as they are.</p>
      <div className="flex flex-wrap items-center gap-4">
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            confirm.ask({
              title: "Put everything back?",
              description: "Restore page order and show hidden pages? All seven feature choices stay as they are.",
              confirmLabel: "Put everything back",
              onConfirm: () => save(resetPageLayout),
            })
          }
        >
          Put everything back
        </Button>
        <p className="text-sm text-muted-foreground">
          Dashboard cards are chosen on the Dashboard. Press Customize there.{" "}
          <a href="#/dashboard" className="underline underline-offset-4">Open the Dashboard</a>
        </p>
      </div>
    </div>
  );
}
