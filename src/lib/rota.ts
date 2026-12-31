"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { addDays, weekdayOf } from "@/rota/time";
import type { Db } from "@/server/db";
import { check, gone, id, mustFind, Refusal, save, type SaveResult } from "@/server/save";
import { changeTeam, lockTeam } from "@/server/team";

/** Everything the rota page can change, with opening hours and time away. */

// ---------- Helpers: only used in this file ----------

/** The most shifts in one week. The data API gives back no more than this at once. */
const MOST_SHIFTS = 1000;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter times like 09:00.");
// `abort`, because the checks after it need a real date.
const date = z.iso.date({ error: "Choose a date.", abort: true });
const week = date.refine((day) => weekdayOf(day) === 0, "Weeks start on a Monday.");

/** Used by: saveShift, removeShift. */
const shiftIds = z.array(id, gone).min(1, gone).max(MOST_SHIFTS, gone);

/** Used by: saveShift. */
const shiftDetails = z
  .object(
    {
      week,
      ids: shiftIds.optional(),
      days: z.array(z.int().min(0).max(6), "Choose at least one day.").min(1, "Choose at least one day."),
      skillId: z.uuid("Choose a skill."),
      start: time,
      end: time,
      staffIds: z.array(id).max(200, "Add up to 200 people at a time."),
      empty: z
        .int("Enter empty places from 0 to 50.")
        .min(0, "Enter empty places from 0 to 50.")
        .max(50, "Enter empty places from 0 to 50."),
    },
    "Fill in the shift’s details.",
  )
  .refine(({ start, end }) => start !== end, "Enter different start and finish times.")
  .refine(({ staffIds, empty }) => staffIds.length + empty > 0, "Choose someone, or add an empty place.")
  .refine(({ ids, days }) => !ids || days.length === 1, "Choose one day.");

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

/** Names whoever would be in two places at once. The database refuses it too. Used by: saveShift. */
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

/** Used by: saveShift, copyLastWeek. */
async function refuseTooMany(db: Db, weekId: string) {
  const { rows } = await db.query("select count(*)::int from shifts where rota_week_id = $1", [weekId]);
  if (rows[0].count > MOST_SHIFTS) throw new Refusal("A week can have up to 1,000 shifts.");
}

// ---------- Shifts ----------

export type ShiftInput = {
  week: string;
  /** Every place on the shift being changed. Left out for a new one. */
  ids?: string[];
  /** Monday is 0. A new shift can be on several days. */
  days: number[];
  skillId: string;
  /** Like "09:00". If the end isn't after the start, it's the next day. */
  start: string;
  end: string;
  staffIds: string[];
  /** Places to fill later. */
  empty: number;
};

export async function saveShift(input: ShiftInput): Promise<SaveResult> {
  return save(() => {
    const shift = check(shiftDetails, input);
    const staffIds = [...new Set(shift.staffIds)];
    const ids = [...new Set(shift.ids)];
    return changeTeam(async (db, teamId) => {
      const { weekId, timezone } = await openWeek(db, teamId, shift.week);
      const found = await db.query(
        `select (select count(*)::int from staff where team_id = $1 and active and id = any($2)) as staff,
           (select count(*)::int from skills where team_id = $1 and id = $3) as skills`,
        [teamId, staffIds, shift.skillId],
      );
      if (found.rows[0].staff !== staffIds.length || !found.rows[0].skills) throw new Refusal(gone);

      const { rows: old } = await db.query(
        `select s.id, a.staff_id from shifts s left join assignments a on a.shift_id = s.id
         where s.team_id = $1 and s.rota_week_id = $2 and s.id = any($3)`,
        [teamId, weekId, ids],
      );
      if (old.length !== ids.length) throw new Refusal(gone);

      // Whoever stays on the shift keeps the same place. Everyone else gets a spare or a new one.
      const kept = new Map(old.map(({ id, staff_id }) => [staff_id, id]));
      const spare = old
        .filter(({ staff_id }) => !staffIds.includes(staff_id))
        .map(({ id }) => id as string);
      const places = [...new Set(shift.days)].flatMap((day) =>
        [...staffIds, ...Array<null>(shift.empty).fill(null)].map((staffId) => ({
          day,
          staffId,
          id: (staffId && kept.get(staffId)) ?? spare.shift() ?? randomUUID(),
        })),
      );
      await db.query("delete from assignments where team_id = $1 and shift_id = any($2)", [teamId, ids]);
      await db.query("delete from shifts where team_id = $1 and id = any($2)", [teamId, spare]);
      await db.query(
        `insert into shifts (id, team_id, rota_week_id, skill_id, during)
         select place.id, $1, $2, $3, tstzrange(
           ($4::date + place.day + $5::time) at time zone $7,
           ($4::date + place.day + $6::time
             + case when $6::time <= $5::time then interval '1 day' else interval '0' end) at time zone $7)
         from unnest($8::uuid[], $9::int[]) as place (id, day)
         on conflict (id) do update set skill_id = excluded.skill_id, during = excluded.during`,
        [
          teamId,
          weekId,
          shift.skillId,
          shift.week,
          shift.start,
          shift.end,
          timezone,
          places.map(({ id }) => id),
          places.map(({ day }) => day),
        ],
      );
      await db.query(
        `insert into assignments (shift_id, team_id, staff_id, during)
         select s.id, s.team_id, place.staff_id, s.during
         from unnest($2::uuid[], $3::uuid[]) as place (id, staff_id)
         join shifts s on s.team_id = $1 and s.id = place.id
         where place.staff_id is not null`,
        [teamId, places.map(({ id }) => id), places.map(({ staffId }) => staffId)],
      );
      await refuseDoubleBooking(db, teamId, staffIds, timezone);
      await refuseTooMany(db, weekId);
    });
  });
}

/** Takes a whole shift off the rota: every place on it. */
export async function removeShift(ids: string[]): Promise<SaveResult> {
  return save(() => {
    const places = [...new Set(check(shiftIds, ids))];
    return changeTeam(async (db, teamId) => {
      const { rows } = await db.query(
        `select distinct w.week_start::text as week from shifts s
         join rota_weeks w on w.id = s.rota_week_id where s.team_id = $1 and s.id = any($2)`,
        [teamId, places],
      );
      if (rows.length !== 1) throw new Refusal(gone);
      await openWeek(db, teamId, rows[0].week);
      const removed = await db.query("delete from shifts where team_id = $1 and id = any($2)", [
        teamId,
        places,
      ]);
      if (removed.rowCount !== places.length) throw new Refusal(gone);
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
           select gen_random_uuid() as id, s.skill_id, a.staff_id, tstzrange(
             ((lower(s.during) at time zone $4) + interval '7 days') at time zone $4,
             ((upper(s.during) at time zone $4) + interval '7 days') at time zone $4) as during
           from shifts s
           join rota_weeks w on w.id = s.rota_week_id
           left join assignments a on a.shift_id = s.id
           where s.team_id = $1 and w.week_start = $3::date - 7
         ), made as (
           insert into shifts (id, team_id, rota_week_id, skill_id, during)
           select id, $1, $2, skill_id, during from copied returning id
         ), filled as (
           insert into assignments (shift_id, team_id, staff_id, during)
           select c.id, $1, c.staff_id, c.during from copied c
           join staff p on p.id = c.staff_id and p.active
           where not exists (
             select 1 from assignments b where b.staff_id = c.staff_id and b.during && c.during
           ) and not exists (
             select 1 from staff_windows v
             where v.staff_id = c.staff_id and v.kind = 'unavailable' and v.during && c.during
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
