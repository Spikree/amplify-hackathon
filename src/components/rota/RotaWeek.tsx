"use client";

import { CalendarPlus, ChevronLeft, ChevronRight, CircleCheck, Copy, Plus, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/team/PageHeader";
import { Problem } from "@/components/team/parts";
import { ShowMore } from "@/components/team/ShowMore";
import { useSave } from "@/components/team/useSave";
import { Tray } from "@/components/Tray";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { copyLastWeek } from "@/lib/rota";
import { addDays, dateWords, dayAt, weekdayOf } from "@/rota/time";
import {
  findProblems,
  placeShifts,
  type PlacedShift,
  type Problem as RotaProblem,
  type RotaShift,
  type RotaTeam,
} from "@/rota/week";
import { ShiftSheet, type NewSlot } from "./ShiftSheet";
import { WeekChart } from "./WeekChart";

const linkTo = (week: string) => `/app/rota?week=${week}`;

export function RotaWeek({
  team,
  week,
  thisWeek,
  shifts,
  now,
}: {
  team: RotaTeam;
  week: string;
  thisWeek: string;
  /** This week's shifts, and the weeks on either side. */
  shifts: RotaShift[];
  now: number;
}) {
  const over = week < thisWeek;
  const today = week === thisWeek ? weekdayOf(dayAt(now, team.zone)) : undefined;
  const [day, setDay] = useState(today ?? 0);
  /** The shift being changed, or roughly when a new one is. */
  const [open, setOpen] = useState<{ places?: PlacedShift[]; slot?: NewSlot } | null>(null);

  const placed = placeShifts(shifts, week, team.zone).filter((shift) => shift.week === week);
  const problems = over ? [] : findProblems({ week, team, shifts, now });
  /** Opens the whole shift that one place belongs to. */
  function openShift(id: string) {
    const one = placed.find((shift) => shift.id === id)!;
    setOpen({ places: placed.filter((shift) => sameShift(shift, one)) });
  }

  return (
    <>
      <PageHeader title="Rota" description={dateWords(week, addDays(week, 6))}>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" size="icon">
            <Link href={linkTo(addDays(week, -7))} aria-label="Week before">
              <ChevronLeft />
            </Link>
          </Button>
          <Button asChild variant="secondary" size="icon">
            <Link href={linkTo(addDays(week, 7))} aria-label="Week after">
              <ChevronRight />
            </Link>
          </Button>
          {week !== thisWeek && (
            <Button asChild variant="secondary">
              <Link href="/app/rota">This week</Link>
            </Button>
          )}
          {placed.length > 0 && !over && (
            <Button onClick={() => setOpen({ slot: { days: [day] } })}>
              <Plus /> Add shifts
            </Button>
          )}
        </div>
      </PageHeader>

      {placed.length ? (
        <div className="grid gap-4">
          {over ? (
            <p className="text-muted-foreground">This week is over, so it can’t be changed.</p>
          ) : (
            <Attention
              problems={problems}
              hoursSet={team.hours.length > 0}
              onPick={({ shiftId, days, gap }) =>
                shiftId ? openShift(shiftId) : setOpen({ slot: { days, ...gap } })
              }
            />
          )}
          <WeekChart
            team={team}
            week={week}
            shifts={placed}
            problems={problems}
            today={today}
            day={day}
            onDay={setDay}
            onPick={over ? undefined : openShift}
            onGap={({ day, from, to }) => setOpen({ slot: { days: [day], from, to } })}
          />
        </div>
      ) : (
        <NothingYet
          team={team}
          week={week}
          over={over}
          canCopy={shifts.some((shift) => shift.week === addDays(week, -7))}
          onAdd={() => setOpen({ slot: { days: [day] } })}
        />
      )}
      {open && (
        <ShiftSheet
          team={team}
          week={week}
          shifts={shifts}
          places={open.places}
          slot={open.slot}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/** Places with the same skill and times are one shift. */
const sameShift = (a: RotaShift, b: RotaShift) =>
  a.skillId === b.skillId && a.start === b.start && a.end === b.end;

function Attention({
  problems,
  hoursSet,
  onPick,
}: {
  problems: RotaProblem[];
  hoursSet: boolean;
  onPick: (problem: RotaProblem) => void;
}) {
  const row = "flex w-full gap-3 px-5 py-3 text-left leading-snug";
  return (
    <Tray title="Needs attention">
      {problems.length ? (
        <ul className="grid py-1.5 md:grid-cols-2">
          <ShowMore
            most={6}
            title="Needs attention"
            count={`${problems.length} things to look at`}
            as="li"
            className="block px-5 py-3"
          >
            {problems.map((problem) => {
              const words = (
                <>
                  <TriangleAlert className="size-5 shrink-0 fill-shift-yellow" strokeWidth={1.75} />
                  <span className="min-w-0 wrap-anywhere">{problem.text}</span>
                </>
              );
              return (
                <li key={problem.text}>
                  {problem.shiftId || problem.gap ? (
                    <button
                      type="button"
                      onClick={() => onPick(problem)}
                      className={`${row} cursor-pointer -outline-offset-3 transition-colors hover:bg-accent`}
                    >
                      {words}
                    </button>
                  ) : (
                    <p className={row}>{words}</p>
                  )}
                </li>
              );
            })}
          </ShowMore>
        </ul>
      ) : (
        <p className="flex gap-3 p-5 leading-snug">
          <CircleCheck className="size-5 shrink-0 text-shift-green" />
          Every shift is filled, and nothing breaks a rule.
        </p>
      )}
      {!hoursSet && (
        <p className="border-t px-5 py-4 text-muted-foreground">
          <Link href="/app/settings" className="font-semibold text-foreground underline underline-offset-4">
            Add your opening hours
          </Link>{" "}
          to see any time when nobody is working.
        </p>
      )}
    </Tray>
  );
}

function NothingYet({
  team,
  week,
  over,
  canCopy,
  onAdd,
}: {
  team: RotaTeam;
  week: string;
  over: boolean;
  canCopy: boolean;
  onAdd: () => void;
}) {
  const { busy, problem, save } = useSave();
  if (over)
    return (
      <Empty className="rounded-3xl bg-muted">
        <EmptyHeader>
          <EmptyTitle>Nothing was planned</EmptyTitle>
          <EmptyDescription>This week is over, so it can’t be changed.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  const ready = team.skills.length > 0;
  return (
    <Empty className="rounded-3xl bg-muted">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CalendarPlus />
        </EmptyMedia>
        <EmptyTitle>Nothing planned yet</EmptyTitle>
        <EmptyDescription>
          {!ready
            ? "Every shift needs a skill, so add those first."
            : canCopy
              ? "Start with last week’s shifts, or add new ones."
              : "Add a shift once and put it on as many days as you like."}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex flex-wrap justify-center gap-2">
          {!ready && (
            <Button asChild>
              <Link href="/app/skills">Add skills</Link>
            </Button>
          )}
          {ready && canCopy && (
            <Button
              disabled={busy}
              onClick={() =>
                save(
                  () => copyLastWeek(week),
                  ({ shifts, empty }) =>
                    toast.success(
                      `Copied ${shifts} ${shifts === 1 ? "shift" : "shifts"}.${
                        empty ? ` ${empty} ${empty === 1 ? "needs" : "need"} someone.` : ""
                      }`,
                    ),
                )
              }
            >
              <Copy /> {busy ? "Copying…" : "Copy last week"}
            </Button>
          )}
          {ready && (
            <Button variant={canCopy ? "secondary" : "default"} onClick={onAdd}>
              <Plus /> Add shifts
            </Button>
          )}
        </div>
        <Problem>{problem}</Problem>
      </EmptyContent>
    </Empty>
  );
}
