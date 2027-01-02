import { useState } from "react";
import { useApp } from "@/components/app/App";
import { ConfirmDialog } from "@/components/team/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { promisesFor } from "@/repair/calls";
import type { Absence, LeftEmpty, Wanted } from "@/repair/saved";
import { count, type Voice } from "@/repair/words";
import { rangeWords } from "@/rota/time";
import { groupBy, list } from "@/rota/week";
import { contains } from "@/solver/rules";
import type { Change, Id } from "@/solver/types";

/** One reason cover is needed, and what to say if it isn't any more. */
export type Need = {
  kind: "out" | "empty";
  /** The absences, or the empty shifts. */
  ids: Id[];
  name: string;
  notes: string[];
  button: string;
  /** The button's full name, for screen readers. */
  label: string;
  title: string;
  description: string;
  confirm: string;
  /** Whether someone was only needed because of this. */
  isFor: (change: Change) => boolean;
};

/** Each person who is out. `left` is what nobody covered, so it's theirs again if they come in. */
export const peopleOut = (out: Absence[], left: LeftEmpty[], zone: string, { nameOf }: Voice) =>
  groupBy(out, ({ staffId }) => staffId).map((absences): Need => {
    const [{ staffId }] = absences;
    const name = nameOf(staffId);
    const ids = absences.map(({ id }) => id);
    // A shift on a day they're out anyway doesn't need saying twice.
    const ranges = absences
      .map(({ range }) => range)
      .filter((range, i, all) => !all.some((other, j) => contains(other, range) && (!contains(range, other) || j < i)));
    return {
      kind: "out",
      ids,
      name,
      notes: ranges.map((range) => rangeWords(range, zone)),
      button: "Can come in",
      label: `${name} can come in after all`,
      title: `${name} can come in after all?`,
      description: `They’ll be back on their shifts ${list(
        ranges.map((range) => rangeWords(range, zone, true)),
      )}, apart from any that someone else has taken.`,
      confirm: "Yes, they can come in",
      isFor: ({ from, shiftId }) =>
        from === staffId || (!from && left.some((place) => place.shiftId === shiftId && place.staffId === staffId)),
    };
  });

/** Each empty shift that needs someone. */
export const emptyShifts = (wanted: Wanted[], { shiftName }: Voice) =>
  groupBy(wanted, ({ shiftId }) => shiftName(shiftId)).map((places): Need => {
    const ids = places.map(({ shiftId }) => shiftId);
    const name = shiftName(ids[0]);
    return {
      kind: "empty",
      ids,
      name,
      notes: ids.length > 1 ? [count(ids.length, "place")] : [],
      button: "Stop looking",
      label: `Stop looking for ${name}`,
      title: "Stop looking for someone?",
      description: `${name}, stays empty.`,
      confirm: "Yes, stop looking",
      isFor: ({ shiftId }) => ids.includes(shiftId),
    };
  });

/** A list of needs, each with a way to stop looking for cover. */
export const NeedList = ({ needs, onPick }: { needs: Need[]; onPick: (need: Need) => void }) => (
  <ul>
    {needs.map((need) => (
      <li key={need.label} className="flex items-center justify-between gap-3 border-t py-2 first:border-t-0">
        <div className="min-w-0 leading-snug">
          <p className="wrap-anywhere">{need.name}</p>
          {need.notes.map((note) => (
            <p key={note} className="text-sm text-muted-foreground">
              {note}
            </p>
          ))}
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="bg-background"
          aria-label={need.label}
          onClick={() => onPick(need)}
        >
          {need.button}
        </Button>
      </li>
    ))}
  </ul>
);

/** Checks before cover is called off. With more than one reason for it, it asks which. */
export function CallOff({
  title,
  needs,
  all,
  promised,
  nameOf,
  onClose,
}: {
  /** The shift that was pressed. */
  title?: string;
  needs: Need[];
  /** Everything the repair under way is for. */
  all: Need[];
  /** What people have said yes to. */
  promised: Change[];
  nameOf: Voice["nameOf"];
  onClose: () => void;
}) {
  const { actions } = useApp();
  const [picked, setPicked] = useState(needs.length === 1 ? needs[0] : undefined);
  if (!picked)
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="pr-10 wrap-anywhere">{title}</DialogTitle>
            <DialogDescription>What’s changed?</DialogDescription>
          </DialogHeader>
          <div className="rounded-2xl bg-muted px-4 py-1">
            <NeedList needs={needs} onPick={setPicked} />
          </div>
        </DialogContent>
      </Dialog>
    );
  // Once there's nothing else to cover, nobody is needed at all.
  const isLast = all.length === 1 && all[0].ids.every((id) => picked.ids.includes(id));
  const letDown = promisesFor(promised, (change) => isLast || picked.isFor(change)).map(({ to }) => nameOf(to));
  return (
    <ConfirmDialog
      title={picked.title}
      description={`${picked.description}${
        letDown.length ? ` ${list([...new Set(letDown)])} said yes to covering, so let them know.` : ""
      }`}
      confirm={picked.confirm}
      variant="default"
      change={() => (picked.kind === "out" ? actions.cancelOut(picked.ids) : actions.stopLooking(picked.ids))}
      onClose={onClose}
    />
  );
}
