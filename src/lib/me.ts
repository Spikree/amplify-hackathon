"use server";

import { addDays, dayAt, minutesInto, mondayOf, parseRange } from "@/rota/time";
import { inTransaction } from "@/server/db";
import { hashLink, linkToken } from "@/server/team";

/** What someone can see with their private link. They can't change anything. */

export type MyShift = {
  id: string;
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

/**
 * Nobody is logged in here, so the link is the only thing that says who is asking. Every query uses
 * the person and team it belongs to, and nothing about anyone else is ever sent.
 */
export async function getMyShifts(token: string): Promise<({ ok: true } & MyShifts) | { ok: false }> {
  // Anything that can't be a link never reaches the database.
  if (!linkToken.safeParse(token).success) return { ok: false };
  return inTransaction(async (db) => {
    const found = await db.query(
      `select p.id, p.team_id as "teamId", p.display_name as name, t.name as team, t.timezone as zone,
         t.staff_weeks_ahead as ahead
       from staff p join teams t on t.id = p.team_id
       where p.link_token_hash = $1 and p.active`,
      [hashLink(token)],
    );
    if (!found.rows[0]) return { ok: false };
    const { id, teamId, name, team, zone, ahead } = found.rows[0];
    const now = Date.now();
    const today = dayAt(now, zone);
    const first = mondayOf(today);
    const last = addDays(first, ahead * 7);

    const { rows: planned } = await db.query(
      `select w.week_start::text as week from rota_weeks w
       where w.team_id = $1 and w.week_start between $2 and $3
         and exists (select 1 from shifts s where s.rota_week_id = w.id)`,
      [teamId, first, last],
    );
    const { rows: shifts } = await db.query(
      // Sunday's night shift is last week's, but it's still going on Monday morning.
      `select s.id, s.during::text, w.week_start::text as week,
         array(
           select k.name from skills k
           where k.id = s.skill_id or k.id in (select skill_id from shift_extra_skills where shift_id = s.id)
           order by k.name
         ) as skills,
         exists (
           select 1 from absences o
           where o.staff_id = a.staff_id and o.cancelled_at is null and o.during && s.during
         ) or exists (
           select 1 from staff_windows v
           where v.staff_id = a.staff_id and v.kind = 'unavailable' and v.during && s.during
         ) as out
       from assignments a
       join shifts s on s.id = a.shift_id
       join rota_weeks w on w.id = s.rota_week_id
       where a.team_id = $1 and a.staff_id = $2 and (
         w.week_start between $3 and $4 or (w.week_start = $3::date - 7 and upper(s.during) > now())
       )
       order by s.during`,
      [teamId, id, first, last],
    );

    const weeks = Array.from({ length: ahead + 1 }, (_, i) => {
      const week = addDays(first, i * 7);
      const own = shifts.filter((shift) => shift.week === week || (i === 0 && shift.week < week));
      return {
        week,
        planned: planned.some((other) => other.week === week),
        minutes: own.reduce((sum, { during, week: its }) => {
          const { start, end } = parseRange(during);
          return its === week ? sum + (end - start) / 60_000 : sum;
        }, 0),
        shifts: own.map(({ id, during, skills, out }): MyShift => {
          const { start, end } = parseRange(during);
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
    return { ok: true, name, team, today, weeks };
  });
}
