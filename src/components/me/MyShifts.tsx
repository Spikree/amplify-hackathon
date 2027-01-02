"use client";

import { Message } from "@/components/Message";
import { Tray } from "@/components/Tray";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { getMyShifts } from "@/lib/me";
import type { MyShift, MyShifts as Shifts } from "@/rota/mine";
import { addDays, dateWords, dayWords, hoursWords } from "@/rota/time";
import { hourCount, list } from "@/rota/week";
import { useMyShifts } from "./useMyShifts";

/** Everything someone sees with their private link. They can only read it. */
export function MyShifts({ getShifts }: { getShifts: typeof getMyShifts }) {
  const { shifts, gone, failed, tryAgain } = useMyShifts(getShifts);
  if (gone)
    return (
      <Message
        title="This link doesn’t work"
        text="It may have been replaced, or part of it is missing. Ask your manager for a new one."
      />
    );
  if (shifts) return <Rota {...shifts} failed={failed} />;
  if (failed)
    return (
      <Message title="We can’t get your shifts" text="Check your connection, then try again.">
        <Button size="lg" onClick={tryAgain}>
          Try again
        </Button>
      </Message>
    );
  return (
    <div role="status" aria-label="Getting your shifts" className="mx-auto max-w-[34rem] py-8 sm:py-14">
      <Skeleton className="h-11 w-56" />
      <Skeleton className="mt-3 h-6 w-40" />
      <Skeleton className="mt-8 h-36 rounded-3xl" />
      <Skeleton className="mt-8 h-72 rounded-3xl" />
    </div>
  );
}

function Rota({ name, team, today, weeks, failed }: Shifts & { failed?: boolean }) {
  const next = weeks.flatMap(({ shifts }) => shifts).find(({ over }) => !over);
  return (
    <div className="mx-auto max-w-[34rem] py-8 sm:py-14">
      <h1 className="text-title">Your shifts</h1>
      <p className="pt-1 text-lg wrap-anywhere text-muted-foreground">
        {name}, {team}
      </p>
      {failed && (
        <p role="status" className="mt-5 rounded-2xl bg-shift-yellow/25 px-5 py-3">
          We can’t reach the server, so this might be out of date.
        </p>
      )}
      <section aria-label="Next shift" className="mt-6 rounded-3xl bg-shift-yellow p-6">
        {next ? (
          <>
            <h2 className="font-semibold">Next shift</h2>
            <p className="pt-3 text-title text-balance">{nearWords(next.day, today)}</p>
            <p className="text-heading">{hoursWords(next.from, next.to)}</p>
            <p className="pt-2 wrap-anywhere">{list(next.skills)}</p>
            {next.out && <p className="pt-2 font-semibold">You’re marked as out for this.</p>}
          </>
        ) : (
          <h2 className="text-heading text-balance">You have no shifts coming up.</h2>
        )}
      </section>
      <div className="grid gap-4 pt-6">
        {weeks.map(({ week, planned, minutes, shifts }, i) => (
          <Tray
            key={week}
            title={["This week", "Next week"][i] ?? dateWords(week, addDays(week, 6))}
            note={[
              i < 2 && dateWords(week, addDays(week, 6)),
              minutes > 0 && hourCount(minutes),
            ]
              .filter(Boolean)
              .join(", ")}
          >
            {shifts.length > 0 ? (
              <ul className="divide-y">
                {shifts.map((shift) => (
                  <Shift key={shift.id} {...shift} isToday={shift.day === today} />
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-muted-foreground">
                {planned ? "No shifts for you." : "Not planned yet."}
              </p>
            )}
          </Tray>
        ))}
      </div>
      <p className="px-2 pt-6 text-muted-foreground">
        The rota can still change, so check back. If you can’t make a shift or want more, tell your manager.
      </p>
      <p className="px-2 pt-3 pb-8 text-muted-foreground">Anyone with this link can see your shifts, so keep it to yourself.</p>
    </div>
  );
}

const nearWords = (day: string, today: string) =>
  day === today ? "Today" : day === addDays(today, 1) ? "Tomorrow" : dayWords(day);

function Shift({ day, from, to, skills, out, over, isToday }: MyShift & { isToday: boolean }) {
  return (
    <li className={`flex flex-wrap items-baseline justify-between gap-x-4 px-5 py-4 leading-snug ${over ? "text-muted-foreground" : ""}`}>
      <p className="font-semibold">
        {dayWords(day)}
        {isToday && !over && (
          <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-sm text-primary-foreground">Today</span>
        )}
      </p>
      <p>{hoursWords(from, to)}</p>
      <p className="w-full min-w-0 pt-0.5 wrap-anywhere text-muted-foreground">
        {over ? "Finished" : list(skills)}
      </p>
      {out && !over && <p className="w-full pt-1 font-semibold text-shift-red">You’re marked as out for this.</p>}
    </li>
  );
}
