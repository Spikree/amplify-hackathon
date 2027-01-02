import { useMemo, useState, type ReactNode } from "react";
import { WeekAndPanel } from "@/components/rota/WeekAndPanel";
import { WeekChart } from "@/components/rota/WeekChart";
import { Button } from "@/components/ui/button";
import { chosenRepair } from "@/repair/calls";
import { whoIsOut, type Absence, type LeftEmpty, type OpenRepair } from "@/repair/saved";
import { answersSoFar, needWords, replyWords, teamVoice } from "@/repair/team";
import { fixWords } from "@/repair/words";
import { placeShifts, type RotaShift, type RotaTeam } from "@/rota/week";
import { overlaps } from "@/solver/rules";
import type { Id } from "@/solver/types";
import { CallOff, emptyShifts, NeedList, peopleOut, type Need } from "./CallOff";
import { comesOffIn, pictureOf } from "./picture";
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
  absences,
  left,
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
  /** Everyone who is out, even if their shifts have been dealt with. */
  absences: Absence[];
  left: LeftEmpty[];
  header: ReactNode;
}) {
  const placed = useMemo(() => placeShifts(shifts, week, team.zone), [shifts, week, team.zone]);
  const voice = useMemo(() => teamVoice(team, week, placed), [team, week, placed]);
  const { nameOf } = voice;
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
  const outs = whoIsOut(own, absences, left);
  const { swaps, steps } = pictureOf({
    voice,
    shifts: placed,
    opened,
    wasOn: (id) => placed.find((shift) => shift.id === id)?.staffId ?? outs.get(id)?.[0].staffId ?? null,
    fix,
    agreed: arranging.agreed,
  });
  const answered = answersSoFar(answers);

  // They might still be marked as out from before. Coming in after all has to clear that too.
  const stillOut = absences.filter(({ staffId, range }) =>
    repair.out.some((out) => out.staffId === staffId && overlaps(out.range, range)),
  );
  const people = peopleOut(stillOut, left, team.zone, voice);
  const empty = emptyShifts(repair.wanted, voice);
  const [stopping, setStopping] = useState<Need[]>();
  const [pressed, setPressed] = useState("");
  /** Why this shift needs cover, to say that it doesn't any more. */
  function pressShift(placeIds: Id[]) {
    const out = [...new Set(placeIds.flatMap((id) => outs.get(id) ?? []))];
    setPressed(voice.shiftName(placeIds[0]));
    setStopping([
      ...peopleOut(out, left, team.zone, voice),
      ...empty.filter(({ ids }) => ids.some((id) => placeIds.includes(id))),
    ]);
  }
  return (
    <>
      {header}
      <WeekAndPanel
        label="Repair"
        words={
          <>
            <h2 className="text-heading wrap-anywhere">
              {needWords(repair, nameOf, team.skills, team.zone)}
              {fix &&
                (fix.changes.length === 0
                  ? fix.uncoveredShiftIds.length > 0 && " Nobody can cover."
                  : fix.uncoveredShiftIds.length > 0
                    ? " Here’s what can be fixed:"
                    : " Here’s the fix:")}
            </h2>
            {fix && <Steps {...steps} />}
          </>
        }
        panel={
          <>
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
                  isOut: repair.out.some(({ staffId }) => staffId === id),
                })}
                comesOff={comesOffIn(placed, opened)}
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
            {[
              { title: "Who’s out", needs: people },
              { title: "Empty shifts", needs: empty },
            ].map(
              ({ title, needs }) =>
                needs.length > 0 && (
                  <div key={title} className="border-t pt-4">
                    <h3 className="py-1 font-semibold">{title}</h3>
                    <NeedList needs={needs} onPick={(need) => setStopping([need])} />
                  </div>
                ),
            )}
          </>
        }
      >
        <WeekChart
          team={team}
          week={week}
          shifts={own}
          problems={[]}
          today={today}
          day={day}
          onDay={onDay}
          repair={{ swaps, settled: fix !== undefined, onShift: pressShift }}
        />
      </WeekAndPanel>
      {stopping && (
        <CallOff
          title={stopping.length > 1 ? pressed : undefined}
          needs={stopping}
          all={[...people, ...empty]}
          promised={arranging.agreed}
          nameOf={nameOf}
          onClose={() => setStopping(undefined)}
        />
      )}
    </>
  );
}
