"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { AuthResult } from "@/lib/auth";
import { requireManager } from "@/server/auth";
import { inTransaction } from "@/server/db";
import {
  changeTeam,
  hashInvite,
  INVITE_COOKIE,
  newInviteToken,
  Refusal,
} from "@/server/team";

/**
 * Everything the team page can change. Anyone can call these directly, so each one checks
 * the login, the team, and what it was given.
 */
export type SaveResult = AuthResult;

// ---------- Helpers: only used in this file ----------

const text = (most: number, message: string) =>
  z.string(message).trim().min(1, message).max(most, message);
const hours = (most: number, message: string) =>
  z
    .number(message)
    .min(0, message)
    .max(most, message)
    .transform((value) => Math.round(value * 60));
const gone = "That isn’t there any more. Reload the page.";
const id = z.uuid(gone);

/** Used by: createTeam, saveTeam. */
const teamDetails = z.object(
  {
    name: text(80, "Enter a team name, in 80 characters or fewer."),
    timezone: z
      .string()
      .refine((zone) => Intl.supportedValuesOf("timeZone").includes(zone), "Choose a time zone."),
    restHours: hours(24, "Enter a rest time from 0 to 24 hours."),
    weekHours: hours(168, "Enter weekly hours from 0 to 168."),
  },
  "Fill in the team’s details.",
);

/** Used by: addSkill, renameSkill. */
const skillName = text(40, "Enter a skill, in 40 characters or fewer.");

/** Used by: savePerson. */
const personDetails = z
  .object(
    {
      id: id.optional(),
      name: text(80, "Enter a name, in 80 characters or fewer."),
      phone: z.string().trim(),
      email: z
        .string()
        .trim()
        .max(254)
        .refine(
          (email) => email === "" || /^\S+@\S+\.\S+$/.test(email),
          "Enter an email address, like alex@example.com.",
        ),
      agreed: z.boolean(),
      weekHours: hours(168, "Enter weekly hours from 0 to 168."),
      skillIds: z.array(id).max(200, "One person can have up to 200 skills."),
    },
    "Fill in the person’s details.",
  )
  .refine(({ phone }) => phone === "" || /^\+?[\d\s().-]{5,29}$/.test(phone), {
    message: "Enter a phone number using digits, spaces and an optional + at the start.",
  });

/** Used by: joinTeam, rememberInvite. */
const inviteToken = z.string().regex(/^[\w-]{43}$/);

/** Turns bad input into a message, or stops the change. Used by: every change below. */
function check<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new Refusal(result.error.issues[0].message);
  return result.data;
}

/** Messages for the database's own checks. Used by: save. */
const databaseMessages: Record<string, string> = {
  one_team_per_manager: "You already run a team. For now, each person can only run one.",
  skills_name_any_case: "You already have that skill.",
  skills_team_id_name_key: "You already have that skill.",
  shifts_team_id_skill_id_fkey: "Shifts on the rota still need this skill, so it can’t be removed.",
};

/** Runs a change, shows the new data, and explains any refusal. Used by: every change below. */
async function save(change: () => Promise<unknown>): Promise<SaveResult> {
  await requireManager();
  try {
    await change();
  } catch (error) {
    const { constraint } = error as { constraint?: string };
    const message =
      error instanceof Refusal ? error.message : constraint && databaseMessages[constraint];
    if (!message) throw error;
    return { ok: false, message };
  }
  refresh();
  return { ok: true };
}

/** Stops the change unless it found exactly one row. Used by: most changes to one thing. */
function mustFind({ rowCount }: { rowCount: number | null }) {
  if (rowCount !== 1) throw new Refusal(gone);
}

// ---------- Team ----------

export type TeamInput = { name: string; timezone: string; restHours: number; weekHours: number };

export async function createTeam(input: TeamInput): Promise<SaveResult> {
  return save(async () => {
    const { name, timezone, restHours, weekHours } = check(teamDetails, input);
    const manager = await requireManager();
    await inTransaction(async (db) => {
      const { rows } = await db.query(
        `insert into teams (name, timezone, min_rest_minutes, max_week_minutes)
         values ($1, $2, $3, $4) returning id`,
        [name, timezone, restHours, weekHours],
      );
      await db.query("insert into team_managers (team_id, user_id) values ($1, $2)", [
        rows[0].id,
        manager.id,
      ]);
    });
  });
}

export async function saveTeam(input: TeamInput): Promise<SaveResult> {
  return save(() => {
    const { name, timezone, restHours, weekHours } = check(teamDetails, input);
    return changeTeam((db, teamId) =>
      db.query(
        `update teams set name = $2, timezone = $3, min_rest_minutes = $4, max_week_minutes = $5
         where id = $1`,
        [teamId, name, timezone, restHours, weekHours],
      ),
    );
  });
}

// ---------- Skills ----------

export async function addSkill(name: string): Promise<SaveResult> {
  return save(() => {
    const clean = check(skillName, name);
    return changeTeam((db, teamId) =>
      db.query("insert into skills (team_id, name) values ($1, $2)", [teamId, clean]),
    );
  });
}

export async function renameSkill(skillId: string, name: string): Promise<SaveResult> {
  return save(() => {
    const values = [check(id, skillId), check(skillName, name)];
    return changeTeam(async (db, teamId) =>
      mustFind(
        await db.query("update skills set name = $3 where team_id = $1 and id = $2", [
          teamId,
          ...values,
        ]),
      ),
    );
  });
}

export async function removeSkill(skillId: string): Promise<SaveResult> {
  return save(() => {
    const skill = check(id, skillId);
    return changeTeam(async (db, teamId) =>
      mustFind(await db.query("delete from skills where team_id = $1 and id = $2", [teamId, skill])),
    );
  });
}

// ---------- Staff ----------

export type PersonInput = {
  /** Left out for someone new. */
  id?: string;
  name: string;
  phone: string;
  email: string;
  agreed: boolean;
  weekHours: number;
  skillIds: string[];
};

export async function savePerson(input: PersonInput): Promise<SaveResult> {
  return save(() => {
    const person = check(personDetails, input);
    const skillIds = [...new Set(person.skillIds)];
    return changeTeam(async (db, teamId) => {
      const values = [
        teamId,
        person.name,
        person.phone || null,
        person.agreed,
        person.weekHours,
        person.email || null,
      ];
      const saved = person.id
        ? await db.query(
            // The date they agreed is kept, unless they take it back.
            `update staff set display_name = $2, phone = $3, email = $6, max_week_minutes = $5,
               contact_agreed_at = case when $4 then coalesce(contact_agreed_at, now()) end
             where team_id = $1 and id = $7 and active returning id`,
            [...values, person.id],
          )
        : await db.query(
            `insert into staff (team_id, display_name, phone, contact_agreed_at, max_week_minutes, email)
             values ($1, $2, $3, case when $4 then now() end, $5, $6) returning id`,
            values,
          );
      mustFind(saved);
      const staffId = saved.rows[0].id;
      await db.query("delete from staff_skills where team_id = $1 and staff_id = $2", [
        teamId,
        staffId,
      ]);
      const added = await db.query(
        `insert into staff_skills (team_id, staff_id, skill_id)
         select team_id, $2, id from skills where team_id = $1 and id = any($3)`,
        [teamId, staffId, skillIds],
      );
      if (added.rowCount !== skillIds.length)
        throw new Refusal("One of those skills has been removed. Reload the page.");
    });
  });
}

/** Clears everything personal, but keeps the row, because old rotas and the log point to it. */
export async function removePerson(staffId: string): Promise<SaveResult> {
  return save(() => {
    const person = check(id, staffId);
    return changeTeam(async (db, teamId) => {
      mustFind(
        await db.query(
          `update staff set active = false, display_name = 'Removed', phone = null, email = null,
             contact_agreed_at = null, link_token_hash = null
           where team_id = $1 and id = $2 and active`,
          [teamId, person],
        ),
      );
      for (const table of ["staff_skills", "staff_windows"])
        await db.query(`delete from ${table} where team_id = $1 and staff_id = $2`, [
          teamId,
          person,
        ]);
    });
  });
}

// ---------- Managers and invites ----------

/** The link's secret part is only ever shown here. We keep a scrambled copy. */
export async function createInvite(): Promise<
  { ok: true; token: string } | { ok: false; message: string }
> {
  const token = newInviteToken();
  const result = await save(() =>
    changeTeam(async (db, teamId, manager) => {
      await db.query("delete from team_invites where team_id = $1 and expires_at <= now()", [
        teamId,
      ]);
      await db.query(
        "insert into team_invites (team_id, token_hash, created_by) values ($1, $2, $3)",
        [teamId, hashInvite(token), manager.id],
      );
    }),
  );
  return result.ok ? { ok: true, token } : result;
}

export async function cancelInvite(inviteId: string): Promise<SaveResult> {
  return save(() => {
    const invite = check(id, inviteId);
    return changeTeam(async (db, teamId) =>
      mustFind(
        await db.query("delete from team_invites where team_id = $1 and id = $2", [teamId, invite]),
      ),
    );
  });
}

/** Any manager can remove any other, or themselves, but a team always keeps one. */
export async function removeManager(userId: string): Promise<SaveResult> {
  return save(() => {
    const target = check(z.string(gone).min(1, gone).max(100, gone), userId);
    return changeTeam(async (db, teamId, manager) => {
      // One removal at a time, so two managers can't remove each other and leave nobody.
      await db.query("select 1 from teams where id = $1 for update", [teamId]);
      const { rows } = await db.query("select user_id from team_managers where team_id = $1", [
        teamId,
      ]);
      const ids = rows.map(({ user_id }) => user_id);
      if (!ids.includes(manager.id) || !ids.includes(target)) throw new Refusal(gone);
      if (ids.length === 1)
        throw new Refusal("You’re the only manager. Invite someone else before you leave.");
      await db.query("delete from team_managers where team_id = $1 and user_id = $2", [
        teamId,
        target,
      ]);
      // Otherwise they could come back with a link they made earlier.
      await db.query("delete from team_invites where team_id = $1 and created_by = $2", [
        teamId,
        target,
      ]);
    });
  });
}

/** Keeps an invite in this browser while its owner signs up or logs in. */
export async function rememberInvite(token: string, next: "signup" | "login") {
  const { success } = inviteToken.safeParse(token);
  if (success)
    (await cookies()).set(INVITE_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.AMPLIFY_BACKEND_URL?.startsWith("https:"),
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });
  redirect(next === "signup" ? "/signup" : "/login");
}

export async function joinTeam(token: string): Promise<SaveResult> {
  const result = await save(async () => {
    const used = "This invite has expired or has already been used. Ask for a new one.";
    const { success } = inviteToken.safeParse(token);
    if (!success) throw new Refusal(used);
    const manager = await requireManager();
    await inTransaction(async (db) => {
      // Deleting the invite is what makes it work once, even if two people open it together.
      const { rows } = await db.query(
        "delete from team_invites where token_hash = $1 and expires_at > now() returning team_id",
        [hashInvite(token)],
      );
      if (!rows[0]) throw new Refusal(used);
      await db.query("insert into team_managers (team_id, user_id) values ($1, $2)", [
        rows[0].team_id,
        manager.id,
      ]);
    });
  });
  if (!result.ok) return result;
  (await cookies()).delete(INVITE_COOKIE);
  redirect("/app");
}
