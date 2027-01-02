"use client";

import { ArrowLeft } from "lucide-react";
import { useMemo, useState } from "react";
import { pictureOf } from "@/components/repair/picture";
import { Steps } from "@/components/repair/Steps";
import { useRedFirst } from "@/components/repair/useRedFirst";
import { WeekAndPanel } from "@/components/rota/WeekAndPanel";
import { WeekChart } from "@/components/rota/WeekChart";
import { PageHeader } from "@/components/team/PageHeader";
import { Names } from "@/components/team/ShowMore";
import { Button } from "@/components/ui/button";
import { whoIsOut, type Absence, type LeftEmpty } from "@/repair/saved";
import { teamVoice } from "@/repair/team";
import {
  gapTitle,
  ifOut,
  trainingFor,
  unfilled,
  weakSpots,
  type Test,
  type TestResult,
  type WeakSpot,
} from "@/repair/weakSpots";
import { count } from "@/repair/words";
import { addDays, dateWords, dayNames, weekdayOf } from "@/rota/time";
import { list, placeShifts, skillName, type RotaShift, type RotaTeam } from "@/rota/week";
import type { Id } from "@/solver/types";
import { HowToReadRatings } from "./RatingMark";
import { StressCaseDetail, StressPanel } from "./StressPanel";
import { useWeakSpots } from "./useWeakSpots";

/** What would happen to a week if each person was out. It's only a test, so the rota never changes. */
export function FindWeakSpots({
  team,
  week,
  shifts,
  now,
  covers,
  absences,
  left,
  today,
  day,
  onDay,
  onBack,
}: {
  team: RotaTeam;
  week: string;
  /** This week's shifts, and the weeks on either side. */
  shifts: RotaShift[];
  now: number;
  /** How many shifts each person has covered lately, if that's known. */
  covers?: Record<Id, number>;
  /** Everyone who is out already, and the shifts that were left empty. */
  absences: Absence[];
  left: LeftEmpty[];
  /** Monday is 0. Left out unless it's this week. */
  today?: number;
  /** The day that narrow screens show. */
  day: number;
  onDay: (day: number) => void;
  onBack: () => void;
}) {
  const { rota, total, status, results, cancel, again } = useWeakSpots(
    useMemo(() => ({ team, week, shifts, now, covers: covers ?? {} }), [team, week, shifts, now, covers]),
  );
  const placed = useMemo(() => placeShifts(shifts, week, team.zone), [shifts, week, team.zone]);
  const voice = useMemo(() => teamVoice(team, week, placed), [team, week, placed]);
  const spots = useMemo(() => weakSpots(results, rota, voice), [results, rota, voice]);
  const training = useMemo(() => (status === "done" ? trainingFor(rota, spots) : undefined), [status, rota, spots]);
  const { nameOf } = voice;
  const own = placed.filter((shift) => shift.week === week);
  const outs = whoIsOut(own, absences, left);
  const empty = unfilled(rota);

  // ---------- One test on the chart ----------

  const [picked, setPicked] = useState<Test>();
  const shown = results.find((result) => result.case === picked);
  const settled = useRedFirst(shown ? 1 : 0);
  const fix = settled ? shown?.repair : undefined;
  const picture = shown && pictureOf({ voice, shifts: placed, opened: shown.case.shiftIds, fix });
  function show(result: TestResult) {
    setPicked(result.case);
    onDay(weekdayOf(result.case.dayKey));
    window.scrollTo({ top: 0 });
  }

  return (
    <>
      <PageHeader title="Weak spots" description={dateWords(week, addDays(week, 6))}>
        <Button variant="secondary" onClick={onBack} autoFocus>
          <ArrowLeft /> Back to the rota
        </Button>
      </PageHeader>
      <p role="status" className="sr-only">
        {status === "running" ? "Testing the week" : `Test finished. ${count(spots.length, "weak spot")}.`}
      </p>
      <WeekAndPanel
        label={shown ? "What would happen" : "Results"}
        panelFirst={!shown}
        words={
          shown ? (
            <>
              <h2 className="text-heading wrap-anywhere">
                What if {nameOf(shown.case.staffId)} was out on {dayNames[weekdayOf(shown.case.dayKey)]}?
                {fix &&
                  (!fix.changes.length
                    ? " Nobody could cover."
                    : fix.uncoveredShiftIds.length
                      ? " Here’s what could be fixed:"
                      : " Here’s the fix:")}
              </h2>
              {fix && <Steps {...picture!.steps} />}
            </>
          ) : (
            <HowToReadRatings />
          )
        }
        panel={
          shown ? (
            <StressCaseDetail
              title={shown.rating === "safe" ? "One call fixes it" : gapTitle(voice, shown)}
              result={shown}
              voice={voice}
              settled={settled}
              notes={notesOn(shown, spots, team)}
              onBack={() => setPicked(undefined)}
            />
          ) : (
            <StressPanel
              status={status}
              done={results.length}
              total={total}
              tried={`We tried each person being out on each day they work${today === undefined ? "" : " for the rest of this week"}.`}
              note={
                empty
                  ? `${count(empty, "place")} ${empty === 1 ? "needs someone already, so it isn’t" : "need someone already, so they aren’t"} part of this test.`
                  : undefined
              }
              unknown={results.filter(({ rating }) => rating === "unknown").length}
              training={
                training && {
                  options: training.map(({ skillId, staffIds, clears }) => ({
                    key: skillId,
                    title: `One more person with ${skillName(team, skillId)}`,
                    note: (
                      <>
                        Clears {clears} of {count(spots.length, "weak spot")}. It could be:{" "}
                        <Names
                          names={staffIds.map(nameOf)}
                          title={`Who could learn ${skillName(team, skillId)}`}
                          count={count(staffIds.length, "person", "people")}
                        />
                      </>
                    ),
                  })),
                }
              }
              spots={spots.map(({ title, rating, results }) => ({
                key: title,
                rating,
                title,
                about: ifOut(results.map(({ case: { staffId } }) => nameOf(staffId))),
                onShow: () => show(results[0]),
              }))}
              onCancel={cancel}
              onAgain={again}
            />
          )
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
          outs={new Map([...outs].map(([id, [{ staffId }]]) => [id, nameOf(staffId)]))}
          repair={picture && { swaps: picture.swaps, settled }}
          tested={
            shown
              ? undefined
              : {
                  ratings: new Map(results.flatMap(({ case: { shiftIds }, rating }) => shiftIds.map((id) => [id, rating]))),
                  onPlace: (placeId) => {
                    const result = results.find(({ case: { shiftIds } }) => shiftIds.includes(placeId));
                    if (result) show(result);
                  },
                }
          }
        />
      </WeekAndPanel>
    </>
  );
}

/** What else to know before relying on a repair. */
function notesOn({ case: test, repair }: TestResult, spots: WeakSpot[], { staff }: RotaTeam) {
  const namesOf = (ids: Id[]) => staff.flatMap(({ id, name }) => (ids.includes(id) ? name : []));
  const same = spots.find(({ results }) => results.some((result) => result.case === test))?.results ?? [];
  const others = namesOf(same.flatMap(({ case: { staffId } }) => (staffId === test.staffId ? [] : staffId)));
  const asked = new Set(repair.changes.map(({ to }) => to));
  const unasked = staff.flatMap(({ id, name, canAsk }) => (asked.has(id) && !canAsk ? name : []));
  return [
    unasked.length ? `${list(unasked)} ${unasked.length === 1 ? "hasn’t" : "haven’t"} said it’s OK to ask.` : [],
    others.length ? `It’s the same ${ifOut(others).replace("If", "if")}.` : [],
  ].flat();
}
