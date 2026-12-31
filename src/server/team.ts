import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { cache } from "react";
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
  "id" | "display_name" | "phone" | "email" | "contact_agreed_at" | "max_week_minutes"
> & { staff_skills: Row<"staff_skills", "skill_id">[] };
export type Skill = Row<"skills", "id" | "name">;
export type Invite = Row<"team_invites", "id" | "created_by" | "expires_at">;
export type Team = Row<"teams", "id" | "name" | "timezone" | "min_rest_minutes" | "max_week_minutes"> & {
  skills: Skill[];
  staff: Person[];
  team_invites: Invite[];
};
export type TeamManager = { user_id: string; name: string; email: string };

// ---------- Helpers: only used in this file ----------

/**
 * Reads from the data API as this manager, so the database only gives back their own team.
 * Used by: getTeam, getTeamManagers.
 */
async function readAsManager<T>(path: string): Promise<T> {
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
    "id,name,timezone,min_rest_minutes,max_week_minutes",
    "skills(id,name)",
    "staff(id,display_name,phone,email,contact_agreed_at,max_week_minutes,staff_skills(skill_id))",
    "team_invites(id,created_by,expires_at)",
  ].join(),
  "staff.active": "is.true",
  "team_invites.expires_at": "gt.now",
  "skills.order": "name",
  "staff.order": "display_name,id",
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

/** Stops a change and undoes all of it. The message is shown to the manager. */
export class Refusal extends Error {}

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

// ---------- Main functions: invites ----------

/** Where the browser keeps an invite while its owner signs up or logs in. */
export const INVITE_COOKIE = "covered_invite";

export const newInviteToken = () => randomBytes(32).toString("base64url");
export const hashInvite = (token: string) => createHash("sha256").update(token).digest();

/** The team an invite is for, or null if it was used, cancelled or has expired. */
export async function findInvite(token: string): Promise<{ team: string } | null> {
  await io();
  const { rows } = await inTransaction((db) =>
    db.query(
      `select t.name as team from team_invites i join teams t on t.id = i.team_id
       where i.token_hash = $1 and i.expires_at > now()`,
      [hashInvite(token)],
    ),
  );
  return rows[0] ?? null;
}
