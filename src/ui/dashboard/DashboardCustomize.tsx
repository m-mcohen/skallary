// src/ui/dashboard/DashboardCustomize.tsx -- the Dashboard's Customize panel: show, hide and reorder
// the Dashboard's cards.
//
// Registries checked: searched for a sortable list with switches. @shadcn has no sortable list
// ("sortable list" found nothing), and @shadcn-studio, @shadcnblocks and @react-bits are not configured
// in this worktree (the search tool answered "Unknown registry"), so no registry item was compared.
// Used what the app already has: Switch, Card and Button from src/components/ui, with @dnd-kit for the
// drag handles, the same way src/ui/PagesLayoutSettings.tsx does. A second, inner list handles the cards
// inside a section. Move up and Move down do the same as dragging, for the keyboard.
//
// The panel holds no state of its own: the Dashboard keeps the draft and draws the cards from it, so
// the Dashboard itself is the preview.
import { useEffect, useRef, type CSSProperties } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

import {
  cardMoveEdit, resolveDashboard, sectionMoveEdit, visibilityEdit,
  type DashboardEdit, type DashboardLayout, type ResolvedCard, type ResolvedSection,
} from "../../domain/dashboard-layout";

export interface DashboardCustomizeProps {
  layout: DashboardLayout;
  hiddenPages: readonly string[];
  /** One thing the person did: a switch flipped or an item moved. */
  onEdit(edit: DashboardEdit): void;
  onDone(): void;
  onCancel(): void;
  onReset(): void;
  busy: boolean;
  error: string | null;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The handle and the two move buttons, shared by a section row and a card row. */
function MoveControls({
  label, index, count, setActivatorNodeRef, attributes, listeners, onMove, busy,
}: {
  busy: boolean;
  label: string;
  index: number;
  count: number;
  setActivatorNodeRef: (el: HTMLElement | null) => void;
  attributes: object;
  listeners: object | undefined;
  onMove: (toIndex: number) => void;
}) {
  return (
    <>
      <span className="flex w-6 justify-center">
        {count > 1 && (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Drag to reorder ${label}`}
            disabled={busy}
            className="cursor-grab touch-none rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing"
          >
            <GripVerticalIcon className="size-4" />
          </button>
        )}
      </span>
      <span className="min-w-0 flex-1 text-sm">{label}</span>
      {count > 1 && (
        <span className="flex gap-1">
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${label} up`} disabled={busy || index === 0} onClick={() => onMove(index - 1)}>
            <ArrowUpIcon />
          </Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${label} down`} disabled={busy || index === count - 1} onClick={() => onMove(index + 1)}>
            <ArrowDownIcon />
          </Button>
        </span>
      )}
    </>
  );
}

function rowStyle(transform: Parameters<typeof CSS.Translate.toString>[0], transition: string | undefined): CSSProperties {
  return { transform: CSS.Translate.toString(transform), transition: prefersReducedMotion() ? undefined : transition };
}

function HiddenNote({ card }: { card: ResolvedCard }) {
  if (!card.hiddenWithPage) return null;
  return (
    <p className="pl-8 text-xs text-muted-foreground">
      {card.id === "goals" || card.id === "yearly" ? "Turn this feature on in Settings, Pages and layout to restore this card." : <>Hidden because the {card.hiddenWithPage} page is hidden. Switch it on to show it anyway.</>}
    </p>
  );
}

function CardRow({
  card, index, count, onToggle, onMove, busy,
}: {
  busy: boolean;
  card: ResolvedCard;
  index: number;
  count: number;
  onToggle: (on: boolean) => void;
  onMove: (toIndex: number) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: card.id, disabled: busy || count < 2 });
  return (
    <li ref={setNodeRef} style={rowStyle(transform, transition)} data-customize-card={card.id} className={"flex flex-col " + (isDragging ? "relative z-10 bg-muted" : "")}>
      <div className="flex items-center gap-2 py-2">
        <MoveControls label={card.label} index={index} count={count} setActivatorNodeRef={setActivatorNodeRef} attributes={attributes} listeners={listeners} onMove={onMove} busy={busy} />
        <Switch checked={!card.hidden} disabled={busy || ((card.id === "goals" || card.id === "yearly") && card.hiddenWithPage !== null)} onCheckedChange={onToggle} aria-label={`Show ${card.label}`} />
      </div>
      <HiddenNote card={card} />
    </li>
  );
}

function SectionRow({
  section, index, count, draft, hiddenPages, onEdit, sensors, busy,
}: {
  busy: boolean;
  section: ResolvedSection;
  index: number;
  count: number;
  draft: DashboardLayout;
  hiddenPages: readonly string[];
  onEdit: (edit: DashboardEdit) => void;
  sensors: ReturnType<typeof useSensors>;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: section.id, disabled: busy });
  const single = section.cards.length === 1 ? section.cards[0] : null;
  const toggle = (card: ResolvedCard, on: boolean) => onEdit(visibilityEdit(card.id, on, hiddenPages));
  const moveInSection = (cardId: string, toIndex: number) => {
    const edit = cardMoveEdit(draft, section.id, cardId, toIndex);
    if (edit) onEdit(edit);
  };
  const onCardDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = section.cards.map((c) => c.id);
    const to = ids.indexOf(String(over.id));
    if (to >= 0) moveInSection(String(active.id), to);
  };
  const onSectionMove = (toIndex: number) => {
    const edit = sectionMoveEdit(draft, section.id, toIndex);
    if (edit) onEdit(edit);
  };
  return (
    <li ref={setNodeRef} style={rowStyle(transform, transition)} data-customize-section={section.id} className={"flex flex-col " + (isDragging ? "relative z-10 bg-muted" : "")}>
      <div className="flex items-center gap-2 py-2">
        <MoveControls label={section.label} index={index} count={count} setActivatorNodeRef={setActivatorNodeRef} attributes={attributes} listeners={listeners} onMove={onSectionMove} busy={busy} />
        {single && <Switch checked={!single.hidden} disabled={busy || ((single.id === "goals" || single.id === "yearly") && single.hiddenWithPage !== null)} onCheckedChange={(on) => toggle(single, on)} aria-label={`Show ${single.label}`} />}
      </div>
      {single && <HiddenNote card={single} />}
      {!single && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={onCardDragEnd}>
          <SortableContext items={section.cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
            <ul className="ml-6 flex flex-col divide-y border-l pl-3" aria-label={`Cards in ${section.label}`}>
              {section.cards.map((card, i) => (
                <CardRow key={card.id} card={card} index={i} count={section.cards.length} onToggle={(on) => toggle(card, on)} onMove={(to) => moveInSection(card.id, to)} busy={busy} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </li>
  );
}

export default function DashboardCustomize({ layout, hiddenPages, onEdit, onDone, onCancel, onReset, busy, error }: DashboardCustomizeProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  // Opening the panel removes the Customize button, so focus moves to the panel's title.
  const titleRef = useRef<HTMLDivElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  const sections = resolveDashboard(layout, hiddenPages);
  const onSectionDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const to = sections.findIndex((s) => s.id === over.id);
    if (to < 0) return;
    const edit = sectionMoveEdit(layout, String(active.id), to);
    if (edit) onEdit(edit);
  };
  return (
    <Card data-testid="dash-customize">
      <CardHeader>
        <CardTitle ref={titleRef} tabIndex={-1} className="text-base outline-none">Customize the Dashboard</CardTitle>
        <CardDescription>
          Switch a card off to hide it, and move cards or whole sections up and down. The month bar always shows. The cards below change as you go,
          and nothing is saved until you press Done.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={onSectionDragEnd}>
          <SortableContext items={sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
            <ul className="flex flex-col divide-y" aria-label="Dashboard sections">
              {sections.map((section, i) => (
                <SectionRow key={section.id} section={section} index={i} count={sections.length} draft={layout} hiddenPages={hiddenPages} onEdit={onEdit} sensors={sensors} busy={busy} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" disabled={busy} onClick={onDone}>Done</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={onReset}>Put everything back</Button>
        </div>
      </CardContent>
    </Card>
  );
}
