import { useMemo, useState, type ReactNode } from "react";
import { WeekChart, type Swap } from "@/components/rota/WeekChart";
import { ConfirmDialog } from "@/components/team/parts";
import { Button } from "@/components/ui/button";
import { cancelOut } from "@/lib/repairs";
import { chosenRepair } from "@/repair/calls";
import type { OpenRepair } from "@/repair/saved";
import { answersSoFar, changeWords, outWords, replyWords, teamVoice } from "@/repair/team";
import { fixWords, inOrder, together } from "@/repair/words";
import { rangeWords } from "@/rota/time";
import { groupBy, list, placeShifts, type RotaShift, type RotaTeam } from "@/rota/week";
import type { Id } from "@/solver/types";
import { RepairPanel } from "./RepairPanel";
import { Steps } from "./Steps";
import { useRedFirst } from "./useRedFirst";
import { useRepair } from "./useRepair";

/** Everything a page needs to find cover. */
export type Open = {
  repair: OpenRepair;
  /** Which version of each week this is. */
  versions: Record<string, number>;
  /** Only sent while someone is out, because that's when they're needed. */
  contacts: Record<Id, { phone: string | null; email: string | null }>;
};

/** The week while someone is out: what went wrong, what would fix it, and who to call. */
export function RepairWeek({
  team,
  week,
  shifts,
  now,
  today,
  day,
  onDay,
  open: { repair, versions, contacts },
  header,
}: {
  team: RotaTeam;
  week: string;
  /** This week's shifts, every other week with a shift to cover, and the weeks on either side. */
  shifts: RotaShift[];
  now: number;
  today?: number;
  day: number;
  onDay: (day: number) => void;
  open: Open;
  header: ReactNode;
}) {
  const placed = useMemo(() => placeShifts(shifts, week, team.zone), [shifts, week, team.zone]);
  const voice = useMemo(() => teamVoice(team, week, placed), [team, week, placed]);
  const { nameOf, shiftNames } = voice;
  const { arranging, calls, answers, opened, applying, act, undoAnswer } = useRepair({
    team,
    shifts,
    repair,
    versions,
    now,
  });
  const redIsOver = useRedFirst(repair.out.length);
  const fix = redIsOver ? chosenRepair(arranging) : undefined;

  const own = placed.filter((shift) => shift.week === week);
  const byId = new Map(placed.map((shift) => [shift.id, shift]));
  /** The same cover on several days is one step. */
  const steps = together(
    voice,
    fix ? inOrder(fix, (id) => byId.get(id)?.start ?? 0) : [],
    ({ shiftId }) => shiftId,
    ({ from, to }) => `${from} ${to}`,
  );
  const swaps = new Map<Id, Swap>(opened.map((id) => [id, { was: nameOf(byId.get(id)!.staffId!) }]));
  steps.forEach((same, i) =>
    same.forEach(({ shiftId, from, to }) =>
      swaps.set(shiftId, { was: from ? nameOf(from) : undefined, now: nameOf(to), step: i + 1 }),
    ),
  );
  const answered = answersSoFar(answers);
  return (
    <>
      {header}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_23rem] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-x-6">
        <div className="px-1 pb-2">
          <h2 className="text-heading wrap-anywhere">
            {outWords(repair.out, nameOf, team.zone)}
            {fix &&
              (fix.changes.length === 0
                ? fix.uncoveredShiftIds.length > 0 && " Nobody can cover."
                : fix.uncoveredShiftIds.length > 0
                  ? " Here’s what can be fixed:"
                  : " Here’s the fix:")}
          </h2>
          {fix && (
            <Steps
              lines={steps.map((same) => ({ shiftId: same[0].shiftId, text: changeWords(voice, same) }))}
              empty={together(voice, fix.uncoveredShiftIds, (id) => id, () => "").map((ids) => ({
                shiftId: ids[0],
                text: list(shiftNames(ids)),
              }))}
            />
          )}
        </div>

        <section
          aria-label="Repair"
          className="flex min-w-0 flex-col gap-6 rounded-3xl bg-muted p-5 sm:p-6 xl:sticky xl:top-21 xl:row-span-2 xl:max-h-[calc(100svh-6.5rem)] xl:overflow-y-auto"
        >
          <p role="status" className="sr-only">
            {fix && !arranging.planning ? fixWords(fix) : "Working out who can cover"}
          </p>
          {fix ? (
            <RepairPanel
              arranging={arranging}
              calls={calls}
              voice={voice}
              contactOf={(id) => ({
                ...(contacts[id] ?? { phone: null, email: null }),
                canAsk: team.staff.some((person) => person.id === id && person.canAsk),
              })}
              act={act}
              busy={applying}
            />
          ) : (
            <p className="text-heading">Working out who can cover.</p>
          )}

          {answered.length > 0 && (
            <details className="border-t pt-4">
              <summary className="cursor-pointer rounded-lg py-1 font-semibold">
                Answers so far ({answered.length})
              </summary>
              <ul className="pt-2">
                {answered.map(({ staffId, reply }) => (
                  <li key={staffId + reply} className="flex items-center justify-between gap-3 border-t py-1 first:border-t-0">
                    <span className="min-w-0 wrap-anywhere">
                      {nameOf(staffId)} {replyWords[reply]}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Undo: ${nameOf(staffId)} ${replyWords[reply]}`}
                      onClick={() => undoAnswer(staffId, reply)}
                    >
                      Undo
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <WhoIsOut team={team} repair={repair} promised={arranging.agreed} nameOf={nameOf} />
        </section>

        <WeekChart
          team={team}
          week={week}
          shifts={own}
          problems={[]}
          today={today}
          day={day}
          onDay={onDay}
          repair={{ swaps, settled: fix !== undefined }}
        />
      </div>
    </>
  );
}

/** Everyone who is out, and a way back for whoever can come in after all. */
function WhoIsOut({
  team,
  repair,
  promised,
  nameOf,
}: {
  team: RotaTeam;
  repair: OpenRepair;
  promised: { from: Id | null; to: Id }[];
  nameOf: (id: Id) => string;
}) {
  const [back, setBack] = useState<Id>();
  const people = groupBy(repair.out, ({ staffId }) => staffId);
  // Once nobody is out, none of the cover is needed.
  const letDown = [
    ...new Set(promised.flatMap(({ from, to }) => (people.length === 1 || from === back ? nameOf(to) : []))),
  ];
  return (
    <div className="border-t pt-4">
      <h3 className="py-1 font-semibold">Who’s out</h3>
      <ul>
        {people.map((absences) => {
          const [{ staffId }] = absences;
          return (
            <li key={staffId} className="flex items-center justify-between gap-3 border-t py-2 first:border-t-0">
              <div className="min-w-0 leading-snug">
                <p className="wrap-anywhere">{nameOf(staffId)}</p>
                {absences.map(({ id, range }) => (
                  <p key={id} className="text-sm text-muted-foreground">
                    {rangeWords(range, team.zone)}
                  </p>
                ))}
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="bg-background"
                aria-label={`${nameOf(staffId)} can come in after all`}
                onClick={() => setBack(staffId)}
              >
                Can come in
              </Button>
            </li>
          );
        })}
      </ul>
      {back && (
        <ConfirmDialog
          title={`${nameOf(back)} can come in after all?`}
          description={`They keep their shifts, and we’ll stop looking for cover.${
            letDown.length ? ` ${list(letDown)} said yes to covering, so let them know.` : ""
          }`}
          confirm="Yes, stop looking"
          variant="default"
          change={() => cancelOut(repair.out.flatMap(({ id, staffId }) => (staffId === back ? id : [])))}
          onClose={() => setBack(undefined)}
        />
      )}
    </div>
  );
}
