"use server";

import { z } from "zod";
import { solverInput, type Answer, type Asked, type Reply } from "@/repair/saved";
import { parseRange } from "@/rota/time";
import type { RotaPerson, RotaShift } from "@/rota/week";
import type { Db } from "@/server/db";
import { closeIfDone, forgetCoverFor, forgetYeses, record } from "@/server/repairs";
import { check, gone, id, mustFind, Refusal, save, type SaveResult } from "@/server/save";
import { changeTeam, lockTeam } from "@/server/team";
import { findFault, type Fault } from "@/solver/check";
import { openings } from "@/solver/rules";
import type { Id } from "@/solver/types";

/** Everything a manager can do to find cover. */

// ---------- Helpers: only used in this file ----------

/** The most shifts, or people, in one repair. */
const MOST = 500;
const ids = z
  .array(id, gone)
  .max(MOST, gone)
  .transform((all) => [...new Set(all)]);
const someIds = ids.refine((all) => all.length > 0, gone);
const reply = z.enum(["yes", "no", "no_answer"], gone);

/** Used by: markOut. */
const outDetails = z.object(
  {
    staffId: id,
    shiftId: id,
    length: z.enum(["shift", "day", "week"], "Choose how long they’re out."),
  },
  "Choose who is out.",
);

/** Used by: saveAnswer. */
const answerDetails = z.object(
  {
    incidentId: id,
    staffId: id,
    asked: z
      .array(z.object({ shiftId: id, givesUp: id.optional(), overLimits: z.boolean(gone).optional() }, gone), gone)
      .min(1, gone)
      .max(MOST, gone)
      // Each shift is there once, either to work or to give up.
      .refine((asked) => {
        const all = asked.flatMap(({ shiftId, givesUp }) => [shiftId, givesUp ?? []].flat());
        return new Set(all).size === all.length;
      }, gone)
      // Whoever goes past their limits keeps their own shifts.
      .refine((asked) => asked.every(({ givesUp, overLimits }) => !givesUp || !overLimits), gone),
    reply,
  },
  gone,
);

/** Used by: takeBack. */
const wrongAnswer = z.object({ incidentId: id, staffId: id, reply }, gone);

/** Used by: applyRepair. */
const repairDetails = z.object(
  {
    id,
    incidentId: id,
    changes: z
      .array(
        z.object({ shiftId: id, staffId: id, givesUp: id.optional(), overLimits: z.boolean(gone).optional() }, gone),
        gone,
      )
      .max(MOST, gone),
    uncovered: ids,
    versions: z
      .array(z.object({ week: z.string(gone).max(10, gone), version: z.int(gone) }, gone), gone)
      .max(MOST, gone),
    provenBest: z.boolean(gone),
  },
  gone,
);

const started = "That shift has already started. You can still change it by hand.";
const changed = "The rota or team has changed since this was worked out, so nothing was saved.";
const faults: Record<Fault, string> = {
  OUT_OF_DATE: changed,
  BREAKS_A_RULE: changed,
  NOT_AGREED: "Not everyone has said yes to this yet, so nothing was saved.",
};

/** The repair under way, or a new one. A team has one at a time. Used by: markOut, wantCover. */
async function openIncident(db: Db, teamId: string): Promise<string> {
  const { rows } = await db.query(
    `with old as (
       select id from incidents where team_id = $1 and closed_at is null
     ), new as (
       insert into incidents (team_id) select $1::uuid where not exists (select 1 from old)
       returning id
     )
     select id from old union all select id from new`,
    [teamId],
  );
  return rows[0].id;
}

/** Someone is out for this time, and needs cover for this shift. Used by: markOut, wantCover. */
async function addOut(
  db: Db,
  teamId: string,
  incidentId: string,
  { staffId, shiftId, during }: { staffId: Id; shiftId: Id; during: string },
) {
  const { rowCount } = await db.query(
    `insert into absences (team_id, incident_id, staff_id, during)
     select $1::uuid, $2::uuid, $3::uuid, $4::tstzrange
     where not exists (
       select 1 from absences where team_id = $1 and incident_id = $2 and staff_id = $3
         and cancelled_at is null and during @> $4::tstzrange
     )`,
    [teamId, incidentId, staffId, during],
  );
  if (!rowCount) return; // They were already marked as out for all of it.
  // They can't cover for anyone else then.
  await db.query(
    `delete from responses r using shifts s
     where r.team_id = $1 and r.incident_id = $2 and r.staff_id = $3 and r.response = 'yes'
       and s.team_id = $1 and s.id = r.shift_id and s.during && $4::tstzrange`,
    [teamId, incidentId, staffId, during],
  );
  await record(db, teamId, incidentId, [{ kind: "out", staffId, shiftId }]);
}

/**
 * Stops the change if this was finished, perhaps by another manager.
 * Used by: saveAnswer, takeBack, startAgain, applyRepair.
 */
async function mustBeOpen(db: Db, teamId: string, incidentId: string) {
  const { rowCount } = await db.query(
    "select 1 from incidents where team_id = $1 and id = $2 and closed_at is null",
    [teamId, incidentId],
  );
  if (!rowCount) throw new Refusal("This has already been sorted out. Here’s the rota as it is now.");
}

/** What the solver would be told if it were asked again right now. Used by: applyRepair. */
async function askAgain(db: Db, teamId: string, incidentId: string, staffIds: Id[], shiftIds: Id[]) {
  const about = [teamId, incidentId];
  const { rows: teams } = await db.query(
    'select timezone as zone, min_rest_minutes as "minRestMinutes" from teams where id = $1',
    [teamId],
  );
  const { rows: absences } = await db.query(
    `select id, staff_id as "staffId", during::text from absences
     where team_id = $1 and incident_id = $2 and cancelled_at is null`,
    about,
  );
  const { rows: wanted } = await db.query(
    'select shift_id as "shiftId" from wanted_shifts where team_id = $1 and incident_id = $2',
    about,
  );
  const { rows: answers } = await db.query(
    `select staff_id as "staffId", shift_id as "shiftId", response as reply,
       gives_up_shift_id as "givesUp", over_limits as "overLimits"
     from responses where team_id = $1 and incident_id = $2`,
    about,
  );
  const places = [...shiftIds, ...wanted.map(({ shiftId }) => shiftId as Id)];
  // Whoever is on the same shifts matters too, because they bring some of the skills it needs.
  const { rows: alongside } = await db.query(
    `select a.staff_id as "staffId" from assignments a
     where a.team_id = $1 and a.during in (select during from shifts where team_id = $1 and id = any($2))`,
    [teamId, places],
  );
  const people = [...absences, ...alongside].map(({ staffId }) => staffId as Id).concat(staffIds);
  const { rows: staff } = await db.query(
    `select p.id, p.display_name as name, p.max_week_minutes as "maxWeekMinutes",
       array(select skill_id::text from staff_skills where staff_id = p.id) as "skillIds",
       array(
         select during::text from staff_windows where staff_id = p.id and kind = 'unavailable'
         union all
         select during::text from absences where staff_id = p.id and cancelled_at is null
       ) as away
     from staff p where p.team_id = $1 and p.id = any($2) and p.active`,
    [teamId, people],
  );
  // Every shift these people have, because rest and hours depend on those too.
  const { rows: shifts } = await db.query(
    `select s.id, w.week_start::text as week, a.staff_id as "staffId", s.during::text,
       array(
         select s.skill_id::text
         union all
         select skill_id::text from shift_extra_skills where shift_id = s.id
       ) as "skillIds"
     from shifts s
     join rota_weeks w on w.id = s.rota_week_id
     left join assignments a on a.shift_id = s.id
     where s.team_id = $1 and (
       a.staff_id = any($3)
       or s.during in (select during from shifts where team_id = $1 and id = any($2))
     )`,
    [teamId, places, people],
  );
  return solverInput({
    team: {
      ...teams[0],
      skills: [],
      hours: [],
      staff: staff.map(
        (person): RotaPerson => ({ ...person, away: person.away.map(parseRange), canAsk: true }),
      ),
    },
    shifts: shifts.map(({ during, ...shift }): RotaShift => ({ ...shift, ...parseRange(during) })),
    repair: {
      out: absences.map(({ during, ...absence }) => ({ ...absence, range: parseRange(during) })),
      wanted: wanted as { shiftId: Id }[],
      answers: answers as Answer[],
      covers: {},
    },
    now: Date.now(),
  });
}

// ---------- Who is out ----------

export type OutInput = {
  staffId: string;
  /** One of their shifts that hasn't started. */
  shiftId: string;
  /** Only that shift, all of that day, or that day and the rest of the week. */
  length: "shift" | "day" | "week";
};

/** Never asks why. Anyone else who is already out is part of the same repair. */
export async function markOut(input: OutInput): Promise<SaveResult> {
  return save(() => {
    const { staffId, shiftId, length } = check(outDetails, input);
    return changeTeam(async (db, teamId) => {
      const { timezone } = await lockTeam(db, teamId);
      // A night shift belongs to the day it starts. So last night's isn't included, and tonight's
      // is, right to the end.
      const { rows } = await db.query(
        `with picked as (
           select a.during, (lower(a.during) at time zone $4)::date::timestamp as day
           from assignments a
           join staff p on p.id = a.staff_id and p.active
           where a.team_id = $1 and a.staff_id = $2 and a.shift_id = $3
         ), days as (
           select during, day at time zone $4 as first, (
             case $5 when 'week' then date_trunc('week', day) + interval '7 days'
               else day + interval '1 day' end
           ) at time zone $4 as last
           from picked
         )
         select lower(during) <= now() as started, (
           case $5 when 'shift' then during else tstzrange(
             greatest(first, (
               select max(upper(a.during)) from assignments a
               where a.team_id = $1 and a.staff_id = $2
                 and (lower(a.during) < first or lower(a.during) <= now())
             )),
             greatest(last, (
               select max(upper(a.during)) from assignments a
               where a.team_id = $1 and a.staff_id = $2
                 and lower(a.during) >= first and lower(a.during) < last
             ))
           ) end
         )::text as during
         from days`,
        [teamId, staffId, shiftId, timezone, length],
      );
      if (!rows[0]) throw new Refusal("They aren’t on that shift any more, so nothing was saved.");
      if (rows[0].started) throw new Refusal(started);

      const incidentId = await openIncident(db, teamId);
      await addOut(db, teamId, incidentId, { staffId, shiftId, during: rows[0].during });
    });
  });
}

/** Puts people back on any shift that was left empty when they were out, unless they're busy. Used by: cancelOut. */
async function putBack(db: Db, teamId: string, absenceIds: Id[]) {
  const { rows } = await db.query(
    `with free as (
       select distinct s.id, s.rota_week_id, s.during, o.staff_id, o.incident_id
       from absences o
       join staff p on p.id = o.staff_id and p.active
       join events e on e.incident_id = o.incident_id and e.staff_id = o.staff_id and e.kind = 'left_empty'
       join shifts s on s.team_id = $1 and s.id = e.shift_id and s.during && o.during
       where o.team_id = $1 and o.id = any($2) and upper(s.during) > now()
         and not exists (
           select 1 from assignments a
           where a.shift_id = s.id or (a.staff_id = o.staff_id and a.during && s.during)
         )
     ), changed as (
       update rota_weeks set version = version + 1
       where team_id = $1 and id in (select rota_week_id from free)
     ), back as (
       insert into assignments (shift_id, team_id, staff_id, during)
       select id, $1, staff_id, during from free
     )
     select id as "shiftId", staff_id as "staffId", incident_id as "incidentId" from free`,
    [teamId, absenceIds],
  );
  await forgetYeses(db, teamId, rows.map(({ shiftId }) => shiftId));
  return rows as { shiftId: Id; staffId: Id; incidentId: Id }[];
}

/**
 * They can come in after all. It works for anyone who is out, even once the rota has changed. Then
 * they go back on any of their shifts that nobody took.
 */
export async function cancelOut(absenceIds: string[]): Promise<SaveResult> {
  return save(() => {
    const absences = check(someIds, absenceIds);
    return changeTeam(async (db, teamId) => {
      await lockTeam(db, teamId);
      const { rows } = await db.query(
        `update absences set cancelled_at = now()
         where team_id = $1 and id = any($2) and cancelled_at is null
         returning incident_id as "incidentId", staff_id as "staffId"`,
        [teamId, absences],
      );
      if (rows.length !== absences.length) throw new Refusal(gone);
      const taken = await putBack(db, teamId, absences);
      const back = new Map(rows.map((row) => [`${row.incidentId} ${row.staffId}`, row]));
      for (const { incidentId, staffId } of back.values()) {
        await forgetCoverFor(db, teamId, incidentId, staffId);
        const own = taken.filter((shift) => shift.incidentId === incidentId && shift.staffId === staffId);
        await record(
          db,
          teamId,
          incidentId,
          own.length ? own.map(({ shiftId }) => ({ kind: "back", staffId, shiftId })) : [{ kind: "back", staffId }],
        );
      }
      await closeIfDone(db, teamId);
    });
  });
}

// ---------- Shifts nobody can work ----------

/**
 * Finds someone for empty shifts, in the same repair as anyone who is out. It works for a shift
 * with someone on it too, if they can't work then: they're marked as out for it.
 */
export async function wantCover(shiftIds: string[]): Promise<SaveResult> {
  return save(() => {
    const wanted = check(someIds, shiftIds);
    return changeTeam(async (db, teamId) => {
      await lockTeam(db, teamId);
      const { rows: shifts } = await db.query(
        `select s.id as "shiftId", s.during::text, lower(s.during) <= now() as started, a.staff_id as "staffId",
           exists (
             select 1 from absences o where o.team_id = $1 and o.staff_id = a.staff_id
               and o.cancelled_at is null and o.during && s.during
           ) or exists (
             select 1 from staff_windows v where v.team_id = $1 and v.staff_id = a.staff_id
               and v.kind = 'unavailable' and v.during && s.during
           ) as away
         from shifts s left join assignments a on a.shift_id = s.id
         where s.team_id = $1 and s.id = any($2)`,
        [teamId, wanted],
      );
      if (shifts.length !== wanted.length) throw new Refusal(gone);
      if (shifts.some(({ staffId, away }) => staffId && !away))
        throw new Refusal("Someone is on that shift now, so nothing was saved.");
      if (shifts.some((shift) => shift.started)) throw new Refusal(started);
      const incidentId = await openIncident(db, teamId);
      for (const shift of shifts) if (shift.staffId) await addOut(db, teamId, incidentId, shift);
      const empty = shifts.flatMap(({ shiftId, staffId }) => (staffId ? [] : shiftId));
      const { rows: added } = await db.query(
        `insert into wanted_shifts (team_id, incident_id, shift_id)
         select $1, $2, unnest($3::uuid[]) on conflict do nothing returning shift_id as "shiftId"`,
        [teamId, incidentId, empty],
      );
      await record(db, teamId, incidentId, added.map(({ shiftId }) => ({ kind: "wanted", shiftId })));
    });
  });
}

/** Leaves empty shifts as they are. Whoever said yes to one isn't needed for it any more. */
export async function stopLooking(shiftIds: string[]): Promise<SaveResult> {
  return save(() => {
    const unwanted = check(someIds, shiftIds);
    return changeTeam(async (db, teamId) => {
      await lockTeam(db, teamId);
      const { rows } = await db.query(
        `delete from wanted_shifts w using incidents i
         where i.team_id = $1 and i.closed_at is null and w.incident_id = i.id and w.shift_id = any($2)
         returning w.incident_id as "incidentId"`,
        [teamId, unwanted],
      );
      if (rows.length !== unwanted.length) throw new Refusal(gone);
      const [{ incidentId }] = rows;
      await forgetYeses(db, teamId, unwanted);
      await record(db, teamId, incidentId, unwanted.map((shiftId) => ({ kind: "not_wanted", shiftId })));
      await closeIfDone(db, teamId);
    });
  });
}

// ---------- What people say ----------

export type AnswerInput = {
  incidentId: string;
  staffId: string;
  /** The shifts they were asked about, each with what they'd give up or go past for it. */
  asked: Asked[];
  reply: Reply;
};

/** Saves what someone said about some shifts. What they said about any others still stands. */
export async function saveAnswer(input: AnswerInput): Promise<SaveResult> {
  return save(() => {
    const { incidentId, staffId, asked, reply } = check(answerDetails, input);
    const shiftIds = asked.map(({ shiftId }) => shiftId);
    return changeTeam(async (db, teamId) => {
      await lockTeam(db, teamId);
      await mustBeOpen(db, teamId, incidentId);
      const { rows: people } = await db.query(
        `select display_name as name, exists (
           select 1 from absences o join shifts s on s.team_id = $1 and s.id = any($4)
           where o.incident_id = $3 and o.staff_id = staff.id and o.cancelled_at is null
             and o.during && s.during
         ) as out
         from staff where team_id = $1 and id = $2 and active`,
        [teamId, staffId, incidentId, shiftIds],
      );
      if (!people[0]) throw new Refusal(gone);
      if (people[0].out) throw new Refusal(`${people[0].name} is out then, so they can’t cover.`);
      const { rows: shifts } = await db.query(
        "select lower(during) <= now() as started from shifts where team_id = $1 and id = any($2)",
        [teamId, shiftIds],
      );
      if (shifts.length !== shiftIds.length) throw new Refusal(gone);
      if (reply === "yes") {
        if (shifts.some((shift) => shift.started)) throw new Refusal(started);
        const { rows: taken } = await db.query(
          `select p.display_name as name from responses r
           join staff p on p.id = r.staff_id
           where r.team_id = $1 and r.incident_id = $2 and r.response = 'yes'
             and r.shift_id = any($3) and r.staff_id <> $4 limit 1`,
          [teamId, incidentId, shiftIds, staffId],
        );
        if (taken[0]) throw new Refusal(`${taken[0].name} has already said yes to that shift.`);
        const givenUp = asked.flatMap(({ givesUp }) => givesUp ?? []);
        const { rows: own } = await db.query(
          `select lower(during) <= now() as started from assignments
           where team_id = $1 and staff_id = $2 and shift_id = any($3)`,
          [teamId, staffId, givenUp],
        );
        if (own.length !== givenUp.length) throw new Refusal(changed);
        if (own.some((shift) => shift.started)) throw new Refusal(started);
      }
      await db.query(
        `insert into responses (team_id, incident_id, staff_id, shift_id, response, gives_up_shift_id, over_limits)
         select $1, $2, $3, "shiftId", $5::text, case when $5::text = 'yes' then "givesUp" end,
           $5::text = 'yes' and coalesce("overLimits", false)
         from jsonb_to_recordset($4) as asked ("shiftId" uuid, "givesUp" uuid, "overLimits" boolean)
         on conflict (incident_id, staff_id, shift_id) do update set
           response = excluded.response, gives_up_shift_id = excluded.gives_up_shift_id,
           over_limits = excluded.over_limits, responded_at = now()`,
        [teamId, incidentId, staffId, JSON.stringify(asked), reply],
      );
      await record(
        db,
        teamId,
        incidentId,
        shiftIds.map((shiftId) => ({ kind: reply, staffId, shiftId })),
      );
    });
  });
}

/** Forgets one kind of answer from someone, for when the wrong button was pressed. */
export async function takeBack(input: Omit<AnswerInput, "asked">): Promise<SaveResult> {
  return save(() => {
    const { incidentId, staffId, reply } = check(wrongAnswer, input);
    return changeTeam(async (db, teamId) => {
      await lockTeam(db, teamId);
      await mustBeOpen(db, teamId, incidentId);
      const { rowCount } = await db.query(
        `delete from responses
         where team_id = $1 and incident_id = $2 and staff_id = $3 and response = $4`,
        [teamId, incidentId, staffId, reply],
      );
      if (!rowCount) throw new Refusal(gone);
      await record(db, teamId, incidentId, [{ kind: "answer_cleared", staffId }]);
    });
  });
}

/** Lets go of every yes, when no repair can keep them all. */
export async function startAgain(incidentId: string): Promise<SaveResult> {
  return save(() => {
    const incident = check(id, incidentId);
    return changeTeam(async (db, teamId) => {
      await lockTeam(db, teamId);
      await mustBeOpen(db, teamId, incident);
      await db.query(
        "delete from responses where team_id = $1 and incident_id = $2 and response = 'yes'",
        [teamId, incident],
      );
      await record(db, teamId, incident, [{ kind: "started_again" }]);
    });
  });
}

// ---------- Changing the rota ----------

export type RepairInput = {
  /** Made by the browser, so sending the same repair twice only changes the rota once. */
  id: string;
  incidentId: string;
  /** They have to have agreed to giving up a shift in return, or to going past their limits. */
  changes: { shiftId: string; staffId: string; givesUp?: string; overLimits?: boolean }[];
  /** Shifts that will be left empty. The manager has to have seen these. */
  uncovered: string[];
  /** Which version of each week this was worked out from. */
  versions: { week: string; version: number }[];
  /** Whether the solver was sure nothing better is possible. */
  provenBest: boolean;
};

/** Makes every change in a repair, or none of them. Everything is checked again first. */
export async function applyRepair(input: RepairInput): Promise<SaveResult> {
  return save(() => {
    const repair = check(repairDetails, input);
    const { incidentId, changes, uncovered } = repair;
    const moved = [...changes.map(({ shiftId }) => shiftId), ...uncovered];
    return changeTeam(async (db, teamId) => {
      await lockTeam(db, teamId);
      const done = await db.query("select 1 from repairs where team_id = $1 and id = $2", [
        teamId,
        repair.id,
      ]);
      if (done.rowCount) return;
      await mustBeOpen(db, teamId, incidentId);

      const { rows: weeks } = await db.query(
        `select id, week_start::text as week, version from rota_weeks
         where team_id = $1 and id in (
           select rota_week_id from shifts where team_id = $1 and id = any($2)
         ) order by week_start for update`,
        [teamId, moved],
      );
      const isSame = (week: string, version: number) =>
        repair.versions.some((used) => used.week === week && used.version === version);
      if (!weeks.every(({ week, version }) => isSame(week, version))) throw new Refusal(changed);

      const now = await askAgain(
        db,
        teamId,
        incidentId,
        changes.map(({ staffId }) => staffId),
        moved,
      );
      const owner = new Map(now.assignments.map(({ shiftId, staffId }) => [shiftId, staffId]));
      const steps = changes.map(({ shiftId, staffId, givesUp, overLimits }) => ({
        shiftId,
        from: owner.get(shiftId) ?? null,
        to: staffId,
        givesUp,
        overLimits,
      }));
      const fault = findFault(now, steps, uncovered);
      if (fault) throw new Refusal(faults[fault]);

      // Any other shift that needed someone is over, and nobody worked it.
      const { rows: missed } = await db.query(
        `with emptied as (
           delete from assignments a using absences o
           where a.team_id = $1 and o.team_id = $1 and o.incident_id = $2 and o.cancelled_at is null
             and a.staff_id = o.staff_id and a.during && o.during and a.shift_id <> all($3)
           returning a.shift_id, a.staff_id
         )
         select shift_id as "shiftId", staff_id as "staffId" from emptied
         union select shift_id, null from wanted_shifts
         where team_id = $1 and incident_id = $2 and shift_id <> all($3)`,
        [teamId, incidentId, moved],
      );
      const opened = openings(now).shiftIds;
      /** With whoever was out, so they can go back on it if they come in after all. */
      const empty = [
        ...uncovered.map((shiftId) => ({ shiftId, staffId: opened.includes(shiftId) ? owner.get(shiftId) : undefined })),
        ...(missed as { shiftId: Id; staffId?: Id }[]),
      ];
      await db.query("delete from assignments where team_id = $1 and shift_id = any($2)", [
        teamId,
        moved,
      ]);
      await db.query(
        `insert into assignments (shift_id, team_id, staff_id, during)
         select s.id, s.team_id, step."to", s.during
         from jsonb_to_recordset($2) as step ("shiftId" uuid, "to" uuid)
         join shifts s on s.team_id = $1 and s.id = step."shiftId"`,
        [teamId, JSON.stringify(steps)],
      );
      await db.query(
        `update rota_weeks set version = version + 1
         where team_id = $1 and id in (
           select rota_week_id from shifts where team_id = $1 and id = any($2)
         )`,
        [teamId, [...moved, ...empty.map(({ shiftId }) => shiftId)]],
      );

      await db.query(
        `insert into repairs (id, team_id, incident_id, status, proven_best, applied_at)
         values ($1, $2, $3, 'applied', $4, now())`,
        [repair.id, teamId, incidentId, repair.provenBest],
      );
      await db.query(
        `insert into repair_weeks (team_id, repair_id, rota_week_id, base_version)
         select $1, $2, * from unnest($3::uuid[], $4::int[])`,
        [teamId, repair.id, weeks.map(({ id }) => id), weeks.map(({ version }) => version)],
      );
      await db.query(
        `insert into repair_changes (team_id, repair_id, shift_id, from_staff_id, to_staff_id)
         select $1, $2, "shiftId", "from", "to"
         from jsonb_to_recordset($3) as step ("shiftId" uuid, "from" uuid, "to" uuid)`,
        [teamId, repair.id, JSON.stringify(steps)],
      );
      mustFind(
        await db.query(
          `update incidents set closed_at = now(), covered_at = case when $3 then now() end
           where team_id = $1 and id = $2`,
          [teamId, incidentId, empty.length === 0],
        ),
      );
      await record(db, teamId, incidentId, [
        { kind: "repair_applied" },
        ...changes.map(({ shiftId, staffId }) => ({ kind: "cover_applied" as const, staffId, shiftId })),
        ...empty.map((shift) => ({ kind: "left_empty" as const, ...shift })),
      ]);
    });
  });
}
