"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getManager, requireManager } from "@/server/auth";
import { inTransaction } from "@/server/db";
import { leaveRepairs } from "@/server/repairs";
import { check, gone, hours, id, mustFind, Refusal, save, text, type SaveResult } from "@/server/save";
import {
  changeTeam,
  findInvite,
  getTeam,
  hashLink,
  INVITE_COOKIE,
  linkToken,
  lockTeam,
  newLinkToken,
} from "@/server/team";

/** Everything the team pages can change, except the rota and opening hours (see rota.ts). */

// ---------- Helpers: only used in this file ----------

/** Used by: createTeam, saveTeam. */
const teamDetails = z.object(
  {
    name: text(80, "Enter a team name, in 80 characters or fewer."),
    timezone: z
      .string()
      .refine((zone) => Intl.supportedValuesOf("timeZone").includes(zone), "Choose a time zone."),
    restHours: hours(24, "Enter a rest time from 0 to 24 hours."),
    weekHours: hours(168, "Enter weekly hours from 0 to 168."),
    weeksAhead: z
      .int("Choose how far ahead staff can see.")
      .min(0, "Choose how far ahead staff can see.")
      .max(12, "Staff can see up to 12 weeks ahead.")
      .optional(),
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

// ---------- Team ----------

export type TeamInput = {
  name: string;
  timezone: string;
  restHours: number;
  weekHours: number;
  /** How many weeks after this one staff can see with their links. Stays as it is if left out. */
  weeksAhead?: number;
};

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
    const { name, timezone, restHours, weekHours, weeksAhead } = check(teamDetails, input);
    return changeTeam(async (db, teamId) => {
      const { timezone: before } = await lockTeam(db, teamId);
      if (timezone !== before) {
        // Shifts, time away and absences are saved as exact moments, so they would all move.
        const { rows } = await db.query(
          `select exists (select 1 from shifts where team_id = $1)
             or exists (select 1 from staff_windows where team_id = $1)
             or exists (select 1 from absences where team_id = $1) as used`,
          [teamId],
        );
        if (rows[0].used)
          throw new Refusal("The time zone can’t change now, because your rota already uses it.");
      }
      await db.query(
        `update teams set name = $2, timezone = $3, min_rest_minutes = $4, max_week_minutes = $5,
           staff_weeks_ahead = coalesce($6, staff_weeks_ahead)
         where id = $1`,
        [teamId, name, timezone, restHours, weekHours, weeksAhead ?? null],
      );
    });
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

/**
 * Clears everything personal, but keeps the row, because old rotas and the log point to it.
 * Their shifts that haven't started yet need someone new.
 */
export async function removePerson(staffId: string): Promise<SaveResult> {
  return save(() => {
    const person = check(id, staffId);
    return changeTeam(async (db, teamId) => {
      await lockTeam(db, teamId);
      mustFind(
        await db.query(
          `update staff set active = false, display_name = 'Removed', phone = null, email = null,
             contact_agreed_at = null, link_token_hash = null, link_made_at = null
           where team_id = $1 and id = $2 and active`,
          [teamId, person],
        ),
      );
      for (const table of ["staff_skills", "staff_windows"])
        await db.query(`delete from ${table} where team_id = $1 and staff_id = $2`, [
          teamId,
          person,
        ]);
      await leaveRepairs(db, teamId, person);
      await db.query(
        `with freed as (
           delete from assignments
           where team_id = $1 and staff_id = $2 and lower(during) > now() returning shift_id
         )
         update rota_weeks set version = version + 1
         where team_id = $1 and id in (
           select rota_week_id from shifts where team_id = $1 and id in (select shift_id from freed)
         )`,
        [teamId, person],
      );
    });
  });
}

// ---------- Staff links ----------

/**
 * Makes someone's private link, which shows them their own shifts (see me.ts). Any link they had
 * before stops working. Like an invite, it's only ever shown here.
 */
export async function makeStaffLink(staffId: string): Promise<{ ok: true; token: string } | { ok: false; message: string }> {
  const token = newLinkToken();
  const result = await save(() => {
    const person = check(id, staffId);
    return changeTeam(async (db, teamId) =>
      mustFind(
        await db.query(
          `update staff set link_token_hash = $3, link_made_at = now()
           where team_id = $1 and id = $2 and active`,
          [teamId, person, hashLink(token)],
        ),
      ),
    );
  });
  return result.ok ? { ok: true, token } : result;
}

export async function turnOffStaffLink(staffId: string): Promise<SaveResult> {
  return save(() => {
    const person = check(id, staffId);
    return changeTeam(async (db, teamId) =>
      mustFind(
        await db.query(
          `update staff set link_token_hash = null, link_made_at = null
           where team_id = $1 and id = $2 and active`,
          [teamId, person],
        ),
      ),
    );
  });
}

// ---------- Managers and invites ----------

/** The link's secret part is only ever shown here. We keep a scrambled copy. */
export async function createInvite(): Promise<
  { ok: true; token: string } | { ok: false; message: string }
> {
  const token = newLinkToken();
  const result = await save(() =>
    changeTeam(async (db, teamId, manager) => {
      await db.query("delete from team_invites where team_id = $1 and expires_at <= now()", [
        teamId,
      ]);
      await db.query(
        "insert into team_invites (team_id, token_hash, created_by) values ($1, $2, $3)",
        [teamId, hashLink(token), manager.id],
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
      await lockTeam(db, teamId);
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

export type OpenInvite = {
  /** The team it's for, or null if it was used, cancelled or has expired. */
  team: string | null;
  /** Who is logged in here, if anyone. */
  email: string | null;
  /** The team they already run, if the invite works and they have one. */
  runs: string | null;
};

/** What someone sees when they open an invite. They might not have an account yet. */
export async function openInvite(token: string): Promise<OpenInvite> {
  // Anything that can't be a link never reaches the database.
  const { success } = linkToken.safeParse(token);
  const [invite, manager] = await Promise.all([success ? findInvite(token) : null, getManager()]);
  const own = invite && manager ? await getTeam() : null;
  return { team: invite?.team ?? null, email: manager?.email ?? null, runs: own?.name ?? null };
}

/** Keeps an invite in this browser while its owner signs up or logs in. */
export async function rememberInvite(token: string, next: "signup" | "login") {
  const { success } = linkToken.safeParse(token);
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
    const { success } = linkToken.safeParse(token);
    if (!success) throw new Refusal(used);
    const manager = await requireManager();
    await inTransaction(async (db) => {
      // Deleting the invite is what makes it work once, even if two people open it together.
      const { rows } = await db.query(
        "delete from team_invites where token_hash = $1 and expires_at > now() returning team_id",
        [hashLink(token)],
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
