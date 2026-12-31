"use client";

import { Pencil, UserRoundX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { OutDialog } from "@/components/repair/OutDialog";
import { OutNotice } from "@/components/repair/OutNotice";
import { RepairWeek, type Open } from "@/components/repair/RepairWeek";
import { Problem } from "@/components/team/parts";
import { useSave } from "@/components/team/useSave";
import { Button } from "@/components/ui/button";
import { applyRepair } from "@/lib/repairs";
import { solverInput, weeksOf, type OpenRepair } from "@/repair/saved";
import { namesOf, outWords } from "@/repair/team";
import { count } from "@/repair/words";
import { dayAt, weekdayOf } from "@/rota/time";
import { placeShifts, type RotaShift, type RotaTeam } from "@/rota/week";
import { openings } from "@/solver/rules";
import type { Id } from "@/solver/types";
import { RotaWeek } from "./RotaWeek";
import { linkTo, WeekHeader } from "./WeekHeader";

/** One week of the rota. While someone is out that week, it's all about finding cover. */
export function RotaPage({
  team,
  week,
  thisWeek,
  shifts,
  now,
  open,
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
  /** A link can open the page with "Who's out?" already asked. */
  startOut: boolean;
}) {
  const router = useRouter();
  const today = week === thisWeek ? weekdayOf(dayAt(now, team.zone)) : undefined;
  const [byHand, setByHand] = useState(false);
  /** The places on the shift it was opened from, if it was. */
  const [marking, setMarking] = useState<{ among?: Id[] } | null>(startOut ? {} : null);
  /** Shifts that still need cover, soonest first. */
  const left = useMemo(() => {
    if (!open) return [];
    const ids = openings(solverInput({ team, shifts, repair: open.repair, now })).shiftIds;
    return placeShifts(shifts, week, team.zone).filter(({ id }) => ids.includes(id)).sort((a, b) => a.start - b.start);
  }, [open, team, shifts, week, now]);
  // Narrow screens show one day at a time, so they start with one that needs cover.
  const [day, setDay] = useState(() => left.find((shift) => shift.week === week)?.day ?? today ?? 0);

  const outButton = week >= thisWeek && shifts.length > 0 && (
    <Button variant="secondary" onClick={() => setMarking({})}>
      <UserRoundX /> Someone’s out
    </Button>
  );
  return (
    <>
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
          outButton={outButton}
          onOut={(among) => setMarking({ among })}
          notice={
            open && (
              <StillLooking team={team} week={week} left={left} repair={open.repair} onBack={() => setByHand(false)} />
            )
          }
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
            if (outFor) setByHand(false);
            if (outFor && outFor.week !== week) return router.push(linkTo(outFor.week));
            if (outFor) setDay(outFor.day);
            if (startOut) router.replace(linkTo(week));
          }}
        />
      )}
    </>
  );
}

/** Says someone is still out, on a week that isn't about them or while it's edited by hand. */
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
      title={outWords(repair.out, namesOf(team.staff), team.zone)}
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
