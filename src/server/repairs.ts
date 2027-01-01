import "server-only";
import { mostPast, type LeftEmpty, type OpenRepair, type PastRepair, type Reply, type StepKind } from "@/repair/saved";
import { parseRange } from "@/rota/time";
import type { Db } from "./db";
import { skillsOf } from "./rota";
import { readAsManager } from "./team";

type SavedAbsence = { id: string; staff_id: string; during: string };
type SavedIncident = {
  id: string;
  opened_at: string;
  covered_at: string | null;
  closed_at: string;
  absences: SavedAbsence[];
  wanted_shifts: {
    shifts: { id: string; skill_id: string; shift_extra_skills: { skill_id: string }[]; during: string };
  }[];
  responses: { staff_id: string; shift_id: string; response: Reply; gives_up_shift_id: string | null; over_limits: boolean }[];
};
type SavedEvent = {
  incident_id: string;
  kind: StepKind;
  staff_id: string | null;
  shift_id: string | null;
  at: string;
};

// ---------- Reading ----------

const readIncidents = (query: Record<string, string>) =>
  readAsManager<SavedIncident[]>(`incidents?${new URLSearchParams(query)}`);

const asAbsence = ({ id, staff_id, during }: SavedAbsence) => ({
  id,
  staffId: staff_id,
  range: parseRange(during),
});

/** What needs cover and what everyone has said, or null if nobody is looking for any. */
export async function getOpenRepair(): Promise<OpenRepair | null> {
  const [open] = await readIncidents({
    select:
      "id,opened_at,absences(id,staff_id,during),wanted_shifts(shifts(id,skill_id,during,shift_extra_skills(skill_id))),responses(staff_id,shift_id,response,gives_up_shift_id,over_limits)",
    closed_at: "is.null",
    "absences.cancelled_at": "is.null",
    "absences.order": "during,id",
    "responses.order": "responded_at,shift_id",
  });
  if (!open) return null;
  const covers = await readAsManager<{ staff_id: string; covers: number }[]>(
    "recent_covers?select=staff_id,covers",
  );
  return {
    id: open.id,
    openedAt: Date.parse(open.opened_at),
    out: open.absences.map(asAbsence),
    wanted: open.wanted_shifts
      .map(({ shifts: { id, during, ...needs } }) => ({ shiftId: id, skillIds: skillsOf(needs), range: parseRange(during) }))
      .sort((a, b) => a.range.start - b.range.start || (a.shiftId < b.shiftId ? -1 : 1)),
    answers: open.responses.map(({ staff_id, shift_id, response, gives_up_shift_id, over_limits }) => ({
      staffId: staff_id,
      shiftId: shift_id,
      reply: response,
      givesUp: gives_up_shift_id,
      overLimits: over_limits,
    })),
    covers: Object.fromEntries(covers.map(({ staff_id, covers }) => [staff_id, covers])),
  };
}

/** Shifts that were left empty in these repairs, and who was out. */
export async function getLeftEmpty(incidentIds: string[]): Promise<LeftEmpty[]> {
  if (!incidentIds.length) return [];
  const events = await readAsManager<{ staff_id: string; shift_id: string }[]>(
    `events?${new URLSearchParams({
      select: "staff_id,shift_id",
      incident_id: `in.(${[...new Set(incidentIds)]})`,
      kind: "eq.left_empty",
      staff_id: "not.is.null",
      order: "id",
    })}`,
  );
  return events.map(({ staff_id, shift_id }) => ({ staffId: staff_id, shiftId: shift_id }));
}

/** Finished repairs, newest first, with what happened in each. Only the last `mostPast` of them. */
export async function getPastRepairs(): Promise<PastRepair[]> {
  const incidents = await readIncidents({
    select: "id,opened_at,covered_at,closed_at,absences(id,staff_id,during)",
    closed_at: "not.is.null",
    order: "opened_at.desc",
    limit: String(mostPast),
    "absences.order": "during,id",
  });
  // A few at a time, so that neither the address nor the answer gets too long.
  const batches = Array.from({ length: Math.ceil(incidents.length / 20) }, (_, i) => incidents.slice(i * 20, i * 20 + 20));
  const events = await Promise.all(
    batches.map((batch) =>
      readAsManager<SavedEvent[]>(
        `events?${new URLSearchParams({
          select: "incident_id,kind,staff_id,shift_id,at",
          incident_id: `in.(${batch.map(({ id }) => id)})`,
          order: "id",
        })}`,
      ),
    ),
  );
  const eventsOf = Map.groupBy(events.flat(), ({ incident_id }) => incident_id);
  return incidents.map(({ id, opened_at, covered_at, closed_at, absences }) => {
    const steps: PastRepair["steps"] = [];
    for (const { kind, staff_id, shift_id, at } of eventsOf.get(id) ?? []) {
      const time = Date.parse(at);
      const last = steps.at(-1);
      // One answer about several shifts is one step.
      if (last?.kind === kind && last.staffId === staff_id && last.at === time)
        last.shiftIds.push(...(shift_id ? [shift_id] : []));
      else steps.push({ kind, at: time, staffId: staff_id, shiftIds: shift_id ? [shift_id] : [] });
    }
    return {
      id,
      openedAt: Date.parse(opened_at),
      coveredAt: covered_at ? Date.parse(covered_at) : null,
      closedAt: Date.parse(closed_at),
      out: absences.map(asAbsence),
      steps,
    };
  });
}

// ---------- Saving: only call these inside `changeTeam`, after `lockTeam` ----------

/** Adds to the permanent log. Only ever IDs: never names, phone numbers or reasons. */
export const record = (
  db: Db,
  teamId: string,
  incidentId: string,
  steps: { kind: StepKind; staffId?: string; shiftId?: string }[],
) =>
  db.query(
    `insert into events (team_id, incident_id, actor, kind, staff_id, shift_id)
     select $1, $2, 'manager', kind, "staffId", "shiftId"
     from jsonb_to_recordset($3) as step (kind text, "staffId" uuid, "shiftId" uuid)`,
    [teamId, incidentId, JSON.stringify(steps)],
  );

/** Whether whoever is on a shift is out for it. In the query around it, `r` is the answer and `place` the assignment. */
const isOut = `exists (
  select 1 from absences o where o.incident_id = r.incident_id and o.staff_id = place.staff_id
    and o.during && place.during and o.cancelled_at is null
)`;

/**
 * Drops every yes about these shifts, whether it was to work one or to give one up. If someone was
 * giving up a shift to cover one of these, they keep it, so nobody is needed for that any more.
 */
export const forgetYeses = (db: Db, teamId: string, shiftIds: string[]) =>
  db.query(
    `with recursive yeses as (
       select r.incident_id, r.shift_id, r.gives_up_shift_id from responses r
       join incidents i on i.id = r.incident_id and i.closed_at is null
       where r.team_id = $1 and r.response = 'yes'
     ), over as (
       select * from yeses where shift_id = any($2) or gives_up_shift_id = any($2)
       union
       select r.* from yeses r join over on over.gives_up_shift_id = r.shift_id
       where not exists (select 1 from assignments place where place.shift_id = r.shift_id and ${isOut})
     )
     delete from responses r using over
     where r.incident_id = over.incident_id and r.shift_id = over.shift_id and r.response = 'yes'`,
    [teamId, shiftIds],
  );

/**
 * For someone who can come in after all. Nobody is needed for their shifts, unless they're still
 * out for one or are giving it up. They don't have to work anyone else's in return either.
 */
export async function forgetCoverFor(db: Db, teamId: string, incidentId: string, staffId: string) {
  const { rows } = await db.query(
    `select r.shift_id as "shiftId" from responses r
     join incidents i on i.id = r.incident_id and i.closed_at is null
     join assignments place on place.shift_id = r.shift_id
     where r.team_id = $1 and r.incident_id = $2 and r.response = 'yes'
       and (place.staff_id = $3 or r.staff_id = $3) and not ${isOut}
       and not exists (select 1 from responses g where g.incident_id = $2 and g.gives_up_shift_id = r.shift_id)`,
    [teamId, incidentId, staffId],
  );
  await forgetYeses(db, teamId, rows.map(({ shiftId }) => shiftId));
}

/** Stops looking for cover once nobody is out and no empty shift needs anyone. */
export const closeIfDone = (db: Db, teamId: string) =>
  db.query(
    // Someone might have been put on an empty shift by hand.
    `with filled as (
       delete from wanted_shifts w using incidents i, assignments a
       where i.team_id = $1 and i.closed_at is null and w.incident_id = i.id and a.shift_id = w.shift_id
       returning w.shift_id
     )
     update incidents i
     set closed_at = now(), covered_at = case when exists (select 1 from filled) then now() end
     where i.team_id = $1 and i.closed_at is null and not exists (
       select 1 from absences o where o.incident_id = i.id and o.cancelled_at is null
     ) and not exists (
       select 1 from wanted_shifts w
       where w.incident_id = i.id and w.shift_id not in (select shift_id from filled)
     )`,
    [teamId],
  );

/** For someone who has been removed from the team, whether they were out or going to cover. */
export async function leaveRepairs(db: Db, teamId: string, staffId: string) {
  const { rows } = await db.query(
    "select id from incidents where team_id = $1 and closed_at is null",
    [teamId],
  );
  const cancelled = await db.query(
    `update absences set cancelled_at = now()
     where team_id = $1 and staff_id = $2 and cancelled_at is null returning incident_id`,
    [teamId, staffId],
  );
  if (!rows[0]) return;
  const incidentId: string = rows[0].id;
  await db.query(
    "delete from responses where team_id = $1 and incident_id = $2 and staff_id = $3",
    [teamId, incidentId, staffId],
  );
  await forgetCoverFor(db, teamId, incidentId, staffId);
  if (cancelled.rows.some(({ incident_id }) => incident_id === incidentId))
    await record(db, teamId, incidentId, [{ kind: "left_team", staffId }]);
  await closeIfDone(db, teamId);
}
