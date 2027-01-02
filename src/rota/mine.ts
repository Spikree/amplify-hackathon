import type { Id, Range } from "@/solver/types";
import { addDays, dayAt, minutesInto } from "./time";

/** What someone sees with their private link, for the app and the demo. Pure logic. */

export type MyShift = {
  id: Id;
  /** The day it starts, like "2027-01-04". */
  day: string;
  /** Minutes after midnight on that day. */
  from: number;
  to: number;
  skills: string[];
  /** They're marked as out or away then, but are still down to work it. */
  out: boolean;
  over: boolean;
};
export type MyShifts = {
  name: string;
  team: string;
  today: string;
  weeks: {
    /** Its Monday. */
    week: string;
    /** Whether the rota has any shifts that week, for anyone. */
    planned: boolean;
    minutes: number;
    /** Soonest first. */
    shifts: MyShift[];
  }[];
};

/** Their weeks, starting with this one. Sunday's night shift is last week's, but can end in this one. */
export const myWeeks = ({
  shifts,
  planned,
  first,
  ahead,
  zone,
  now,
}: {
  /** Only theirs, soonest first. */
  shifts: (Range & { id: Id; week: string; skills: string[]; out: boolean })[];
  /** The weeks with any shifts. */
  planned: string[];
  /** This week's Monday. */
  first: string;
  /** How many weeks after this one they can see. */
  ahead: number;
  zone: string;
  now: number;
}): MyShifts["weeks"] =>
  Array.from({ length: ahead + 1 }, (_, i) => {
    const week = addDays(first, i * 7);
    const own = shifts.filter((shift) => shift.week === week || (i === 0 && shift.week < week));
    return {
      week,
      planned: planned.includes(week),
      minutes: own.reduce((sum, { start, end, week: its }) => (its === week ? sum + (end - start) / 60_000 : sum), 0),
      shifts: own.map(({ id, start, end, skills, out }) => {
        const day = dayAt(start, zone);
        return {
          id,
          day,
          from: minutesInto(day, start, zone),
          to: minutesInto(day, end, zone),
          skills,
          out,
          over: end <= now,
        };
      }),
    };
  });
