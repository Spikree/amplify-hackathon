import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { Refusal } from "@/rota/checks";
import { getToken, requireManager, type Manager } from "./auth";
import { sendToBackend } from "./backend";
import type { Database } from "./database.types";
import { inTransaction, type Db } from "./db";

type Tables = Database["public"]["Tables"];
type Row<Table extends keyof Tables, Column extends keyof Tables[Table]["Row"]> = Pick<
  Tables[Table]["Row"],
  Column
>;

export type Person = Row<
  "staff",
  "id" | "display_name" | "phone" | "email" | "contact_agreed_at" | "max_week_minutes" | "link_made_at"
> & {
  staff_skills: Row<"staff_skills", "skill_id">[];
  /** Time away that isn't over yet. */
  staff_windows: { id: string; during: string }[];
  /** The same, for when they were marked as out. */
  absences: { id: string; incident_id: string; during: string }[];
};
export type Skill = Row<"skills", "id" | "name">;
export type Invite = Row<"team_invites", "id" | "created_by" | "expires_at">;
export type Team = Row<
  "teams",
  "id" | "name" | "timezone" | "min_rest_minutes" | "max_week_minutes" | "staff_weeks_ahead"
> & {
  skills: Skill[];
  staff: Person[];
  opening_hours: Row<"opening_hours", "weekday" | "opens" | "closes">[];
  team_invites: Invite[];
};
export type TeamManager = { user_id: string; name: string; email: string };

// ---------- Helpers ----------

/**
 * Reads from the data API as this manager, so the database only gives back their own team. Any
 * list it gives back stops at 1,000 rows.
 * Used by: getTeam, getTeamManagers, rota.ts and repairs.ts.
 */
export async function readAsManager<T>(path: string): Promise<T> {
  const token = await getToken();
  if (!token) redirect("/login");
  const response = await sendToBackend(`/rest/${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Can't read the team (${response.status}).`);
  return response.json();
}

/** What `getTeam` asks for: the team, with everything that belongs to it. */
const teamQuery = new URLSearchParams({
  select: [
    "id,name,timezone,min_rest_minutes,max_week_minutes,staff_weeks_ahead",
    "skills(id,name)",
    "staff(id,display_name,phone,email,contact_agreed_at,max_week_minutes,link_made_at,staff_skills(skill_id),staff_windows(id,during),absences(id,incident_id,during))",
    "opening_hours(weekday,opens,closes)",
    "team_invites(id,created_by,expires_at)",
  ].join(),
  "staff.active": "is.true",
  "staff.staff_windows.kind": "eq.unavailable",
  "staff.staff_windows.during": "ov.[now,)",
  "staff.absences.cancelled_at": "is.null",
  "staff.absences.during": "ov.[now,)",
  "team_invites.expires_at": "gt.now",
  "skills.order": "name",
  "staff.order": "display_name,id",
  "staff.staff_windows.order": "during",
  "staff.absences.order": "during",
  "opening_hours.order": "weekday",
  "team_invites.order": "expires_at",
}).toString();

// ---------- Main functions: reading ----------

/** The team this manager runs, or null if they haven't got one yet. */
export const getTeam = cache(async (): Promise<Team | null> => {
  const [team] = await readAsManager<Team[]>(`teams?${teamQuery}`);
  return team ?? null;
});

/** For pages that only make sense with a team. */
export async function requireTeam(): Promise<Team> {
  await requireManager();
  return (await getTeam()) ?? redirect("/app/new");
}

export const getTeamManagers = () => readAsManager<TeamManager[]>("rpc/my_team_managers");

// ---------- Main functions: saving ----------

/**
 * Runs a change for whoever is logged in. The team comes from their login, never from what
 * the browser sent. The database's rules don't apply here, so every query must use `teamId`.
 */
export async function changeTeam<T>(
  work: (db: Db, teamId: string, manager: Manager) => Promise<T>,
): Promise<T> {
  const manager = await requireManager();
  return inTransaction(async (db) => {
    const { rows } = await db.query("select team_id from team_managers where user_id = $1", [
      manager.id,
    ]);
    if (!rows[0]) throw new Refusal("You don’t run a team any more. Reload the page.");
    return work(db, rows[0].team_id, manager);
  });
}

/**
 * Makes other changes to the same team's rota, people and settings wait for this one, so two
 * managers can't undo each other's work by saving at the same moment.
 */
export async function lockTeam(db: Db, teamId: string): Promise<{ timezone: string }> {
  const { rows } = await db.query(
    "select timezone from teams where id = $1 for no key update",
    [teamId],
  );
  return rows[0];
}

// ---------- Main functions: links ----------

/** The secret part of an invite or a staff link. We only ever keep a scrambled copy. */
export const newLinkToken = () => randomBytes(32).toString("base64url");
export const hashLink = (token: string) => createHash("sha256").update(token).digest();
export const linkToken = z.string().regex(/^[\w-]{43}$/);

/** Where the browser keeps an invite while its owner signs up or logs in. */
export const INVITE_COOKIE = "covered_invite";

/** The team an invite is for, or null if it was used, cancelled or has expired. */
export async function findInvite(token: string): Promise<{ team: string } | null> {
  await io();
  const { rows } = await inTransaction((db) =>
    db.query(
      `select t.name as team from team_invites i join teams t on t.id = i.team_id
       where i.token_hash = $1 and i.expires_at > now()`,
      [hashLink(token)],
    ),
  );
  return rows[0] ?? null;
}
