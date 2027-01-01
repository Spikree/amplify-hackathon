"use server";

import { z } from "zod";
import type { Change, Place } from "@/rota/edit";
import { addDays, DAY, weekdayOf } from "@/rota/time";
import { inSkillOrder } from "@/rota/week";
import type { Db } from "@/server/db";
import { closeIfDone } from "@/server/repairs";
import { check, gone, id, mustFind, Refusal, save, type SaveResult } from "@/server/save";
import { changeTeam, lockTeam } from "@/server/team";

/** Everything the rota page can change, with opening hours and time away. */

// ---------- Helpers: only used in this file ----------

/** The most shifts in one week. The data API gives back no more than this at once. */
const MOST_SHIFTS = 1000;

/** The most skills one shift can need. */
const MOST_SKILLS = 20;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter times like 09:00.");
// `abort`, because the checks after it need a real date.
const date = z.iso.date({ error: "Choose a date.", abort: true });
const week = date.refine((day) => weekdayOf(day) === 0, "Weeks start on a Monday.");

/** One place on a shift, before or after a change. Used by: changeShifts. */
const place = z
  .object(
    {
      id,
      skillIds: z
        .array(id, gone)
        .min(1, "Choose at least one skill.")
        .max(MOST_SKILLS, `A shift can need up to ${MOST_SKILLS} skills.`)
        .transform((ids) => inSkillOrder(ids.map((skill) => skill.toLowerCase()))),
      staffId: id.nullable(),
      day: z.int(gone).min(0, gone).max(6, gone),
      from: z.int(gone).min(0, gone).max(DAY - 1, gone),
      to: z.int(gone),
    },
    gone,
  )
  .refine(({ from, to }) => to > from && to < from + DAY, "Enter different start and finish times.");

/** Used by: changeShifts. */
const shiftChanges = z.object(
  {
    week,
    changes: z
      .array(z.object({ before: place.nullable(), after: place.nullable() }, gone), gone)
      .min(1, gone)
      .max(MOST_SHIFTS, "That’s too many shifts to change at once.")
      // Each one is about a single place, and no place is in two of them.
      .refine((changes) => {
        const ids = changes.map(({ before, after }) => (before ?? after)?.id);
        return new Set(ids).size === ids.length && !ids.includes(undefined);
      }, gone)
      .refine(
        (changes) => changes.every(({ before, after }) => !before || !after || before.id === after.id),
        gone,
      ),
  },
  gone,
);

/** Used by: saveOpeningHours. */
const openingHours = z
  .array(z.object({ opens: time, closes: time }, "Enter opening and closing times.").nullable())
  .length(7, "Fill in all seven days.");

/** Used by: addTimeAway. */
const awayDetails = z
  .object({ staffId: id, from: date, to: date }, "Fill in the dates.")
  .refine(({ from, to }) => from <= to, "The last day can’t be before the first.")
  .refine(({ from, to }) => to <= addDays(from, 366), "Enter up to a year at a time.");

/**
 * Gets a week ready to change, making it if it's new. Its version goes up by one, so a repair
 * worked out from the old rota can be refused.
 * Used by: every change to a week.
 */
async function openWeek(db: Db, teamId: string, monday: string) {
  const { timezone } = await lockTeam(db, teamId);
  const { rows } = await db.query(
    `select $2::date + 7 <= today as over, $2::date > today + 366 as far
     from (select (now() at time zone $1)::date as today) as clock`,
    [timezone, monday],
  );
  if (rows[0].over) throw new Refusal("That week is over, so it can’t be changed.");
  if (rows[0].far) throw new Refusal("You can plan up to a year ahead.");
  const saved = await db.query(
    `insert into rota_weeks (team_id, week_start) values ($1, $2)
     on conflict (team_id, week_start) do update set version = rota_weeks.version + 1
     returning id`,
    [teamId, monday],
  );
  return { weekId: saved.rows[0].id as string, timezone };
}

/** Names whoever would be in two places at once. The database refuses it too. Used by: changeShifts. */
async function refuseDoubleBooking(db: Db, teamId: string, staffIds: string[], timezone: string) {
  const { rows } = await db.query(
    `select p.display_name as name, to_char(lower(a.during) at time zone $3, 'FMDay') as day
     from assignments a
     join assignments b on b.staff_id = a.staff_id and b.shift_id <> a.shift_id and b.during && a.during
     join staff p on p.id = a.staff_id
     where a.team_id = $1 and b.team_id = $1 and a.staff_id = any($2)
     order by lower(a.during) limit 1`,
    [teamId, staffIds, timezone],
  );
  if (rows[0])
    throw new Refusal(`${rows[0].name} is already working at that time on ${rows[0].day}.`);
}

/** Used by: changeShifts, copyLastWeek. */
async function refuseTooMany(db: Db, weekId: string) {
  const { rows } = await db.query("select count(*)::int from shifts where rota_week_id = $1", [weekId]);
  if (rows[0].count > MOST_SHIFTS) throw new Refusal("A week can have up to 1,000 shifts.");
}

// ---------- Shifts ----------

/**
 * Makes any changes to one week, or none of them if something is wrong. Each one says what a
 * place was like before, so nothing is saved over a change this page hasn't seen yet.
 */
export async function changeShifts(input: { week: string; changes: Change[] }): Promise<SaveResult> {
  return save(() => {
    const { week: monday, changes } = check(shiftChanges, input);
    const before = changes.flatMap(({ before }) => before ?? []);
    const after = changes.flatMap(({ after }) => after ?? []);
    const added = changes.flatMap(({ before, after }) => (!before && after) || []);
    const kept = changes.flatMap(({ before, after }) => (before && after) || []);
    const removed = changes.flatMap(({ before, after }) => (after ? [] : before!.id));
    // Someone who has left can stay on a shift, but can't be put on another.
    const joining = changes.flatMap(({ before, after }) =>
      after?.staffId && after.staffId !== before?.staffId ? after.staffId : [],
    );

    return changeTeam(async (db, teamId) => {
      const { weekId, timezone } = await openWeek(db, teamId, monday);
      /** Runs a query that can use these places as a table. $1 is the team, and $2 is the week. */
      const using = (places: Place[], query: string) =>
        db.query(
          `with place as (
             select id, "skillIds" as skill_ids, "staffId" as staff_id, tstzrange(
               ($4::date + make_interval(days => day, mins => "from")) at time zone $5,
               ($4::date + make_interval(days => day, mins => "to")) at time zone $5) as during
             from jsonb_to_recordset($3) as given (
               id uuid, "skillIds" uuid[], "staffId" uuid, day int, "from" int, "to" int)
           ) ${query}`,
          [teamId, weekId, JSON.stringify(places), monday, timezone],
        );

      const same = await using(
        before,
        `select 1 from place
         join shifts s on s.id = place.id and s.during = place.during
           and place.skill_ids = array(
             select s.skill_id union all select skill_id from shift_extra_skills where shift_id = s.id
             order by 1
           )
         left join assignments a on a.shift_id = s.id
         where s.team_id = $1 and s.rota_week_id = $2 and a.staff_id is not distinct from place.staff_id`,
      );
      if (same.rowCount !== before.length)
        throw new Refusal("That shift was changed somewhere else, so nothing was saved. This is how it is now.");
      const skillIds = [...new Set(after.flatMap(({ skillIds }) => skillIds))];
      const staffIds = [...new Set(joining)];
      const found = await db.query(
        `select (select count(*)::int from staff where team_id = $1 and active and id = any($2)) as staff,
           (select count(*)::int from skills where team_id = $1 and id = any($3)) as skills`,
        [teamId, staffIds, skillIds],
      );
      if (found.rows[0].staff !== staffIds.length || found.rows[0].skills !== skillIds.length)
        throw new Refusal(gone);

      await db.query("delete from assignments where team_id = $1 and shift_id = any($2)", [
        teamId,
        before.map(({ id }) => id),
      ]);
      await db.query("delete from shifts where team_id = $1 and id = any($2)", [teamId, removed]);
      // Anyone who said yes to one of these while finding cover said yes to how it was before.
      await db.query(
        `delete from responses r using incidents i
         where i.team_id = $1 and i.closed_at is null and r.incident_id = i.id
           and r.response = 'yes' and r.shift_id = any($2)`,
        [teamId, before.map(({ id }) => id)],
      );
      await using(
        kept,
        `update shifts s set skill_id = place.skill_ids[1], during = place.during from place
         where s.team_id = $1 and s.rota_week_id = $2 and s.id = place.id`,
      );
      await using(
        added,
        `insert into shifts (id, team_id, rota_week_id, skill_id, during)
         select id, $1, $2, skill_ids[1], during from place`,
      );
      await db.query("delete from shift_extra_skills where team_id = $1 and shift_id = any($2)", [
        teamId,
        kept.map(({ id }) => id),
      ]);
      await using(
        after,
        `insert into shift_extra_skills (team_id, shift_id, skill_id)
         select s.team_id, s.id, extra from place
         join shifts s on s.team_id = $1 and s.rota_week_id = $2 and s.id = place.id
         cross join unnest(place.skill_ids[2:]) as extra`,
      );
      await using(
        after,
        `insert into assignments (shift_id, team_id, staff_id, during)
         select s.id, s.team_id, place.staff_id, s.during from place
         join shifts s on s.team_id = $1 and s.rota_week_id = $2 and s.id = place.id
         where place.staff_id is not null`,
      );
      await refuseDoubleBooking(db, teamId, after.flatMap(({ staffId }) => staffId ?? []), timezone);
      await refuseTooMany(db, weekId);
      await closeIfDone(db, teamId);
    });
  });
}

/**
 * Fills an empty week with the shifts from the week before, at the same clock times. Anyone who
 * has left, is away, or would be in two places at once is left off, so their place is empty.
 */
export async function copyLastWeek(
  monday: string,
): Promise<{ ok: true; shifts: number; empty: number } | { ok: false; message: string }> {
  let copied = { shifts: 0, empty: 0 };
  const result = await save(() => {
    const to = check(week, monday);
    return changeTeam(async (db, teamId) => {
      const { weekId, timezone } = await openWeek(db, teamId, to);
      const { rowCount } = await db.query("select 1 from shifts where rota_week_id = $1 limit 1", [weekId]);
      if (rowCount) throw new Refusal("This week already has shifts, so nothing was copied.");
      const { rows } = await db.query(
        `with copied as (
           select gen_random_uuid() as id, s.id as old_id, s.skill_id, a.staff_id, tstzrange(
             ((lower(s.during) at time zone $4) + interval '7 days') at time zone $4,
             ((upper(s.during) at time zone $4) + interval '7 days') at time zone $4) as during
           from shifts s
           join rota_weeks w on w.id = s.rota_week_id
           left join assignments a on a.shift_id = s.id
           where s.team_id = $1 and w.week_start = $3::date - 7
         ), made as (
           insert into shifts (id, team_id, rota_week_id, skill_id, during)
           select id, $1, $2, skill_id, during from copied returning id
         ), extra as (
           insert into shift_extra_skills (team_id, shift_id, skill_id)
           select $1, c.id, e.skill_id from copied c join shift_extra_skills e on e.shift_id = c.old_id
         ), filled as (
           insert into assignments (shift_id, team_id, staff_id, during)
           select c.id, $1, c.staff_id, c.during from copied c
           join staff p on p.id = c.staff_id and p.active
           where not exists (
             select 1 from assignments b where b.staff_id = c.staff_id and b.during && c.during
           ) and not exists (
             select 1 from staff_windows v
             where v.staff_id = c.staff_id and v.kind = 'unavailable' and v.during && c.during
           ) and not exists (
             select 1 from absences o
             where o.team_id = $1 and o.staff_id = c.staff_id and o.cancelled_at is null
               and o.during && c.during
           ) returning 1
         )
         select (select count(*)::int from made) as shifts, (select count(*)::int from filled) as filled`,
        [teamId, weekId, to, timezone],
      );
      const [{ shifts, filled }] = rows;
      if (!shifts) throw new Refusal("Last week has nothing to copy.");
      copied = { shifts, empty: shifts - filled };
    });
  });
  return result.ok ? { ok: true, ...copied } : result;
}

// ---------- Opening hours ----------

/** One entry for each day from Monday. Null means closed. */
export type OpeningHoursInput = ({ opens: string; closes: string } | null)[];

export async function saveOpeningHours(input: OpeningHoursInput): Promise<SaveResult> {
  return save(() => {
    const open = check(openingHours, input).flatMap((day, index) =>
      day ? { weekday: index + 1, ...day } : [],
    );
    return changeTeam(async (db, teamId) => {
      await lockTeam(db, teamId);
      await db.query("delete from opening_hours where team_id = $1", [teamId]);
      await db.query(
        `insert into opening_hours (team_id, weekday, opens, closes)
         select $1, * from unnest($2::int[], $3::time[], $4::time[])`,
        [
          teamId,
          open.map(({ weekday }) => weekday),
          open.map(({ opens }) => opens),
          open.map(({ closes }) => closes),
        ],
      );
    });
  });
}

// ---------- Time away ----------

export type TimeAwayInput = {
  staffId: string;
  /** The first and last whole days they can't work. */
  from: string;
  to: string;
};

/** Never asks why. `shifts` is how many they're already down for on those days. */
export async function addTimeAway(
  input: TimeAwayInput,
): Promise<{ ok: true; shifts: number } | { ok: false; message: string }> {
  let shifts = 0;
  const result = await save(() => {
    const { staffId, from, to } = check(awayDetails, input);
    return changeTeam(async (db, teamId) => {
      const { timezone } = await lockTeam(db, teamId);
      const { rows } = await db.query("select $2::date < (now() at time zone $1)::date as over", [
        timezone,
        to,
      ]);
      if (rows[0].over) throw new Refusal("Those days are over. Choose days still to come.");
      const added = await db.query(
        `insert into staff_windows (team_id, staff_id, kind, during)
         select team_id, id, 'unavailable', tstzrange(
           $3::date::timestamp at time zone $5, ($4::date + 1)::timestamp at time zone $5)
         from staff where team_id = $1 and id = $2 and active returning during::text`,
        [teamId, staffId, from, to, timezone],
      );
      mustFind(added);
      const booked = await db.query(
        `select count(*)::int from assignments
         where team_id = $1 and staff_id = $2 and during && $3::tstzrange`,
        [teamId, staffId, added.rows[0].during],
      );
      shifts = booked.rows[0].count;
    });
  });
  return result.ok ? { ok: true, shifts } : result;
}

export async function removeTimeAway(windowId: string): Promise<SaveResult> {
  return save(() => {
    const away = check(id, windowId);
    return changeTeam(async (db, teamId) =>
      mustFind(
        await db.query(
          "delete from staff_windows where team_id = $1 and id = $2 and kind = 'unavailable'",
          [teamId, away],
        ),
      ),
    );
  });
}
