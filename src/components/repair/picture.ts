import type { Swap } from "@/components/rota/WeekChart";
import { givenUpIn, isIn } from "@/repair/calls";
import { changeWords } from "@/repair/team";
import { inOrder, together, type Voice } from "@/repair/words";
import { list, type PlacedShift } from "@/rota/week";
import type { Change, Id, Repair } from "@/solver/types";

/** What a repair does to each place on the chart, and the same in words. The numbers match. */
export function pictureOf({
  voice,
  shifts,
  opened,
  wasOn = (shiftId) => shifts.find(({ id }) => id === shiftId)?.staffId ?? null,
  fix,
  agreed = [],
}: {
  voice: Voice;
  shifts: PlacedShift[];
  /** The places that need cover. */
  opened: Id[];
  /** Whoever would be on a place, if they weren't out. */
  wasOn?: (shiftId: Id) => Id | null;
  /** Left out while it's only showing what went wrong. */
  fix?: Repair;
  /** What people have said yes to. */
  agreed?: Change[];
}) {
  const { nameOf, shiftNames } = voice;
  const byId = new Map(shifts.map((shift) => [shift.id, shift]));
  const nameIfAny = (staffId: Id | null) => (staffId ? nameOf(staffId) : undefined);
  /** The same cover on several days is one step. */
  const steps = together(
    voice,
    fix ? inOrder(fix, (id) => byId.get(id)?.start ?? 0) : [],
    ({ shiftId }) => shiftId,
    ({ from, to }) => `${from} ${to}`,
  );

  const swaps = new Map<Id, Swap>(opened.map((id) => [id, { was: nameIfAny(wasOn(id)), open: true }]));
  steps.forEach((same, i) =>
    same.forEach((change) =>
      swaps.set(change.shiftId, {
        was: nameIfAny(change.from),
        now: nameOf(change.to),
        step: i + 1,
        open: opened.includes(change.shiftId),
        agreed: isIn(agreed)(change),
      }),
    ),
  );
  const givenUp = new Map(
    fix && givenUpIn(fix, comesOffIn(shifts, opened)).map(({ shiftId, staffId }) => [shiftId, staffId]),
  );
  givenUp.forEach((staffId, shiftId) => swaps.set(shiftId, { was: nameOf(staffId) }));

  return {
    swaps,
    /** For `Steps`. */
    steps: {
      lines: steps.map((same) => ({ shiftId: same[0].shiftId, text: changeWords(voice, same) })),
      empty: together(voice, fix?.uncoveredShiftIds ?? [], (id) => id, (id) => givenUp.get(id) ?? "").map((ids) => {
        const from = givenUp.get(ids[0]);
        const names = list(shiftNames(ids));
        return {
          shiftId: ids[0],
          text: from ? `${nameOf(from)} comes off ${names}, and nobody takes it.` : `Still empty: ${names}.`,
        };
      }),
    },
  };
}

/** Who comes off a shift if a repair leaves it empty. Nobody comes off one that was already open. */
export const comesOffIn = (shifts: PlacedShift[], opened: Id[]) => (shiftId: Id) =>
  opened.includes(shiftId) ? undefined : shifts.find(({ id }) => id === shiftId)?.staffId;
