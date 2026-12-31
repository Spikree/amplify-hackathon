import { useMemo, useState, type ReactNode } from "react";
import { WeekChart, type Swap } from "@/components/rota/WeekChart";
import { ConfirmDialog } from "@/components/team/parts";
import { Button } from "@/components/ui/button";
import { cancelOut, stopLooking } from "@/lib/repairs";
import { chosenRepair } from "@/repair/calls";
import type { OpenRepair } from "@/repair/saved";
import { answersSoFar, changeWords, needWords, replyWords, teamVoice } from "@/repair/team";
import { count, fixWords, inOrder, together, type Voice } from "@/repair/words";
import { rangeWords } from "@/rota/time";
import { groupBy, list, placeShifts, type RotaShift, type RotaTeam } from "@/rota/week";
import type { SaveResult } from "@/server/save";
import type { Change, Id } from "@/solver/types";
import { RepairPanel } from "./RepairPanel";
import { Steps } from "./Steps";
import { useRedFirst } from "./useRedFirst";
import { useRepair } from "./useRepair";

/** Everything a page needs to find cover. */
export type Open = {
  repair: OpenRepair;
  /** Which version of each week this is. */
  versions: Record<string, number>;
  /** Only sent while someone is finding cover, because that's when they're needed. */
  contacts: Record<Id, { phone: string | null; email: string | null }>;
};

/** The week while it needs cover: what went wrong, what would fix it, and who to call. */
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
  const redIsOver = useRedFirst(repair.out.length + repair.wanted.length);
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
  const nameIfAny = (staffId: Id | null) => (staffId ? nameOf(staffId) : undefined);
  const swaps = new Map<Id, Swap>(opened.map((id) => [id, { was: nameIfAny(byId.get(id)!.staffId) }]));
  steps.forEach((same, i) =>
    same.forEach(({ shiftId, from, to }) =>
      swaps.set(shiftId, { was: nameIfAny(from), now: nameOf(to), step: i + 1 }),
    ),
  );
  const answered = answersSoFar(answers);
  return (
    <>
      {header}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_23rem] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-x-6">
        <div className="px-1 pb-2">
          <h2 className="text-heading wrap-anywhere">
            {needWords(repair, nameOf, team.skills, team.zone)}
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
          <Needs zone={team.zone} repair={repair} promised={arranging.agreed} voice={voice} />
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

/** One reason cover is needed, and what to say if it isn't any more. */
type Need = {
  name: string;
  notes: string[];
  button: string;
  /** The button's full name, for screen readers. */
  label: string;
  title: string;
  description: string;
  /** Whether someone was only needed because of this. */
  isFor: (change: Change) => boolean;
  stop: () => Promise<SaveResult>;
};

/** Everyone who is out, and any empty shifts that need someone, each with a way to stop looking. */
function Needs({
  zone,
  repair,
  promised,
  voice: { nameOf, shiftName },
}: {
  zone: string;
  repair: OpenRepair;
  promised: Change[];
  voice: Voice;
}) {
  const [stopping, setStopping] = useState<Need>();
  const people = groupBy(repair.out, ({ staffId }) => staffId).map((absences): Need => {
    const [{ staffId }] = absences;
    const name = nameOf(staffId);
    return {
      name,
      notes: absences.map(({ range }) => rangeWords(range, zone)),
      button: "Can come in",
      label: `${name} can come in after all`,
      title: `${name} can come in after all?`,
      description: "They keep their shifts, and we’ll stop looking for cover.",
      isFor: ({ from }) => from === staffId,
      stop: () => cancelOut(absences.map(({ id }) => id)),
    };
  });
  const empty = groupBy(repair.wanted, ({ shiftId }) => shiftName(shiftId)).map((places): Need => {
    const ids = places.map(({ shiftId }) => shiftId);
    const name = shiftName(ids[0]);
    return {
      name,
      notes: ids.length > 1 ? [count(ids.length, "place")] : [],
      button: "Stop looking",
      label: `Stop looking for ${name}`,
      title: "Stop looking for someone?",
      description: `${name}, stays empty.`,
      isFor: ({ shiftId }) => ids.includes(shiftId),
      stop: () => stopLooking(ids),
    };
  });
  // Once there's nothing else to cover, nobody is needed at all.
  const isLast = people.length + empty.length === 1;
  const letDown = promised.flatMap((change) => (isLast || stopping?.isFor(change) ? nameOf(change.to) : []));
  return (
    <>
      {[
        { title: "Who’s out", needs: people },
        { title: "Empty shifts", needs: empty },
      ].map(
        ({ title, needs }) =>
          needs.length > 0 && (
            <div key={title} className="border-t pt-4">
              <h3 className="py-1 font-semibold">{title}</h3>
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
                      variant="secondary"
                      size="sm"
                      className="bg-background"
                      aria-label={need.label}
                      onClick={() => setStopping(need)}
                    >
                      {need.button}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ),
      )}
      {stopping && (
        <ConfirmDialog
          title={stopping.title}
          description={`${stopping.description}${
            letDown.length ? ` ${list([...new Set(letDown)])} said yes to covering, so let them know.` : ""
          }`}
          confirm="Yes, stop looking"
          variant="default"
          change={stopping.stop}
          onClose={() => setStopping(undefined)}
        />
      )}
    </>
  );
}
