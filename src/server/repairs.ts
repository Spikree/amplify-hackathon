import "server-only";
import type { OpenRepair, PastRepair, Reply, StepKind } from "@/repair/saved";
import { parseRange } from "@/rota/time";
import type { Db } from "./db";
import { readAsManager } from "./team";

type SavedAbsence = { id: string; staff_id: string; during: string };
type SavedIncident = {
  id: string;
  opened_at: string;
  covered_at: string | null;
  closed_at: string;
  absences: SavedAbsence[];
  responses: { staff_id: string; shift_id: string; response: Reply }[];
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

/** Who is out and what everyone has said, or null if nobody is looking for cover. */
export async function getOpenRepair(): Promise<OpenRepair | null> {
  const [open] = await readIncidents({
    select: "id,opened_at,absences(id,staff_id,during),responses(staff_id,shift_id,response)",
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
    answers: open.responses.map(({ staff_id, shift_id, response }) => ({
      staffId: staff_id,
      shiftId: shift_id,
      reply: response,
    })),
    covers: Object.fromEntries(covers.map(({ staff_id, covers }) => [staff_id, covers])),
  };
}

/** The last 20 repairs that are finished, newest first, with what happened in each. */
export async function getPastRepairs(): Promise<PastRepair[]> {
  const incidents = await readIncidents({
    select: "id,opened_at,covered_at,closed_at,absences(id,staff_id,during)",
    closed_at: "not.is.null",
    order: "opened_at.desc",
    limit: "20",
    "absences.order": "during,id",
  });
  if (!incidents.length) return [];
  const events = await readAsManager<SavedEvent[]>(
    `events?${new URLSearchParams({
      select: "incident_id,kind,staff_id,shift_id,at",
      incident_id: `in.(${incidents.map(({ id }) => id)})`,
      order: "id",
    })}`,
  );
  return incidents.map(({ id, opened_at, covered_at, closed_at, absences }) => {
    const steps: PastRepair["steps"] = [];
    for (const { incident_id, kind, staff_id, shift_id, at } of events) {
      if (incident_id !== id) continue;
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

/** Nobody is needed for this person's shifts any more, apart from any they're still out for. */
export const forgetCoverFor = (db: Db, teamId: string, incidentId: string, staffId: string) =>
  db.query(
    `delete from responses r using assignments a
     where r.team_id = $1 and r.incident_id = $2 and r.response = 'yes'
       and a.shift_id = r.shift_id and a.staff_id = $3 and not exists (
         select 1 from absences o where o.incident_id = $2 and o.staff_id = $3
           and o.cancelled_at is null and o.during && a.during
       )`,
    [teamId, incidentId, staffId],
  );

/** Stops looking for cover once there's nobody left to cover for. */
export const closeIfNobodyIsOut = (db: Db, teamId: string) =>
  db.query(
    `update incidents i set closed_at = now()
     where team_id = $1 and closed_at is null and not exists (
       select 1 from absences a where a.incident_id = i.id and a.cancelled_at is null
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
  await closeIfNobodyIsOut(db, teamId);
}
