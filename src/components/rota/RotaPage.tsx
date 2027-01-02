"use client";

import { Pencil, ShieldAlert, UserRoundX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { CallOff, emptyShifts, peopleOut, type Need } from "@/components/repair/CallOff";
import { OutDialog } from "@/components/repair/OutDialog";
import { OutNotice } from "@/components/repair/OutNotice";
import { RepairWeek, type Open } from "@/components/repair/RepairWeek";
import { FindWeakSpots } from "@/components/stress/FindWeakSpots";
import { Problem } from "@/components/team/parts";
import { tryChange, useSave } from "@/components/team/useSave";
import { Button } from "@/components/ui/button";
import { applyRepair, wantCover } from "@/lib/repairs";
import { solverInput, weeksOf, type Absence, type LeftEmpty, type OpenRepair } from "@/repair/saved";
import { namesOf, needWords, teamVoice } from "@/repair/team";
import { count } from "@/repair/words";
import { dayAt, weekdayOf } from "@/rota/time";
import { placeShifts, type RotaShift, type RotaTeam } from "@/rota/week";
import { openings } from "@/solver/rules";
import type { Id } from "@/solver/types";
import { RotaWeek } from "./RotaWeek";
import { linkTo, WeekHeader } from "./WeekHeader";

/** One week of the rota. While any of it needs cover, it's all about finding someone. */
export function RotaPage({
  team,
  week,
  thisWeek,
  shifts,
  now,
  open,
  absences,
  left: leftEmpty,
  startOut,
}: {
  team: RotaTeam;
  week: string;
  thisWeek: string;
  /** This week's shifts, every other week with a shift to cover, and the weeks on either side. */
  shifts: RotaShift[];
  now: number;
  /** Left out when nobody is looking for cover. */
  open?: Open;
  /** Everyone who is out, even if their shifts have been dealt with. */
  absences: Absence[];
  /** Shifts that nobody covered for them. */
  left: LeftEmpty[];
  /** A link can open the page with "Who's out?" already asked. */
  startOut: boolean;
}) {
  const router = useRouter();
  const today = week === thisWeek ? weekdayOf(dayAt(now, team.zone)) : undefined;
  const [byHand, setByHand] = useState(false);
  /** The places on the shift it was opened from, if it was. */
  const [marking, setMarking] = useState<{ among?: Id[] } | null>(startOut ? {} : null);
  /** What the solver would be asked, while a repair is under way. */
  const input = useMemo(
    () => open && solverInput({ team, shifts, repair: open.repair, now }),
    [open, team, shifts, now],
  );
  /** Shifts that still need cover, soonest first. */
  const left = useMemo(() => {
    if (!input) return [];
    const ids = openings(input).shiftIds;
    return placeShifts(shifts, week, team.zone).filter(({ id }) => ids.includes(id)).sort((a, b) => a.start - b.start);
  }, [input, team, shifts, week]);
  /** Someone who was out, and can come in after all. */
  const [coming, setComing] = useState<Need>();
  const voice = useMemo(() => teamVoice(team, week, placeShifts(shifts, week, team.zone)), [team, week, shifts]);
  // Narrow screens show one day at a time, so they start with one that needs cover.
  const [day, setDay] = useState(() => left.find((shift) => shift.week === week)?.day ?? today ?? 0);

  /** Shows who can cover, which is at the top of the page. */
  const showRepair = () => {
    setByHand(false);
    window.scrollTo({ top: 0 });
  };

  const [, startWanting] = useTransition();
  const findCover = (placeIds: Id[]) =>
    startWanting(async () => {
      const result = await tryChange(() => wantCover(placeIds));
      if (result.ok) return showRepair();
      toast.error(result.message);
      router.refresh();
    });

  const [testing, setTesting] = useState(false);
  /** Someone is on a shift this week that hasn't started, so there's something to test. */
  const canTest = shifts.some((shift) => shift.week === week && shift.start > now && shift.staffId);

  const outButton = week >= thisWeek && shifts.length > 0 && (
    <Button variant="secondary" onClick={() => setMarking({})}>
      <UserRoundX /> Someone’s out
    </Button>
  );
  return (
    <>
      {testing && (
        <FindWeakSpots
          team={team}
          week={week}
          shifts={shifts}
          now={now}
          covers={open?.repair.covers}
          absences={absences}
          left={leftEmpty}
          today={today}
          day={day}
          onDay={setDay}
          onBack={() => setTesting(false)}
        />
      )}
      {/* Only hidden while it's tested, so what was changed can still be undone afterwards. */}
      <Activity mode={testing ? "hidden" : "visible"}>
        {open && !byHand && weeksOf(open.repair, team.zone).includes(week) ? (
          <RepairWeek
            team={team}
            week={week}
            shifts={shifts}
            now={now}
            today={today}
            day={day}
            onDay={setDay}
            open={open}
            absences={absences}
            left={leftEmpty}
            header={
              <WeekHeader week={week} thisWeek={thisWeek}>
                {outButton}
                <Button variant="secondary" onClick={() => setByHand(true)}>
                  <Pencil /> Edit by hand
                </Button>
              </WeekHeader>
            }
          />
        ) : (
          <RotaWeek
            team={team}
            week={week}
            thisWeek={thisWeek}
            today={today}
            day={day}
            onDay={setDay}
            shifts={shifts}
            now={now}
            buttons={
              // On a phone these go last, which leaves room for "Add" beside the arrows.
              <div className="contents max-sm:*:order-last">
                {outButton}
                {canTest && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setTesting(true);
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    <ShieldAlert />
                    <span className="max-sm:hidden">Find weak spots</span>
                    <span className="sm:hidden">Weak spots</span>
                  </Button>
                )}
              </div>
            }
            onOut={(among) => setMarking({ among })}
            onFindCover={findCover}
            absences={absences}
            left={leftEmpty}
            onNeed={setComing}
            notice={
              open && (
                <StillLooking team={team} week={week} left={left} repair={open.repair} onBack={showRepair} />
              )
            }
          />
        )}
      </Activity>
      {coming && (
        <CallOff
          needs={[coming]}
          all={
            open
              ? [...peopleOut(open.repair.out, leftEmpty, team.zone, voice), ...emptyShifts(open.repair.wanted, voice)]
              : []
          }
          promised={input?.lockedChanges ?? []}
          nameOf={voice.nameOf}
          onClose={() => setComing(undefined)}
        />
      )}
      {marking && (
        <OutDialog
          team={team}
          week={week}
          shifts={shifts}
          out={open?.repair.out ?? []}
          now={now}
          among={marking.among}
          onClose={(outFor) => {
            setMarking(null);
            if (outFor) showRepair();
            if (outFor && outFor.week !== week) return router.push(linkTo(outFor.week));
            if (outFor) setDay(outFor.day);
            if (startOut) router.replace(linkTo(week));
          }}
        />
      )}
    </>
  );
}

/** Says cover is still needed, on a week that isn't about it or while it's edited by hand. */
function StillLooking({
  team,
  week,
  left,
  repair,
  onBack,
}: {
  team: RotaTeam;
  week: string;
  /** Shifts that still need cover, soonest first. */
  left: RotaShift[];
  repair: OpenRepair;
  onBack: () => void;
}) {
  const { busy, problem, save } = useSave();
  return (
    <OutNotice
      title={needWords(repair, namesOf(team.staff), team.skills, team.zone)}
      button={
        !left.length ? (
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              save(() =>
                applyRepair({
                  id: crypto.randomUUID(),
                  incidentId: repair.id,
                  changes: [],
                  uncovered: [],
                  versions: [],
                  provenBest: true,
                }),
              )
            }
          >
            Done
          </Button>
        ) : left.some((shift) => shift.week === week) ? (
          <Button size="sm" onClick={onBack}>
            Find cover
          </Button>
        ) : (
          <Button asChild size="sm">
            <Link href={linkTo(left[0].week)}>Find cover</Link>
          </Button>
        )
      }
    >
      <p>
        {left.length
          ? `${count(left.length, "shift")} still ${left.length === 1 ? "needs" : "need"} cover.`
          : "Nothing is left to cover."}
      </p>
      <Problem>{problem}</Problem>
    </OutNotice>
  );
}
