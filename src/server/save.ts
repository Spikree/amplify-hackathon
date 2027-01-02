import "server-only";
import { refresh } from "next/cache";
import { z } from "zod";
import type { AuthResult } from "@/lib/auth";
import { Refusal, why } from "@/rota/checks";
import { requireManager } from "./auth";

/**
 * What every saved change has in common. Anyone can call a server action directly, so each one
 * checks the login, the team, and what it was given.
 * Used by: lib/team.ts, lib/rota.ts and lib/repairs.ts.
 */
export type SaveResult = AuthResult;

// ---------- Checking what came in ----------

export const text = (most: number, message: string) =>
  z.string(message).trim().min(1, message).max(most, message);
export const hours = (most: number, message: string) =>
  z
    .number(message)
    .min(0, message)
    .max(most, message)
    .transform((value) => Math.round(value * 60));
export const id = z.uuid(why.gone);

/** Turns bad input into a message, or stops the change. */
export function check<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new Refusal(result.error.issues[0].message);
  return result.data;
}

/** Stops the change unless it found exactly one row. */
export function mustFind({ rowCount }: { rowCount: number | null }) {
  if (rowCount !== 1) throw new Refusal(why.gone);
}

// ---------- Saving ----------

/** Messages for the database's own checks. */
const databaseMessages: Record<string, string> = {
  one_team_per_manager: "You already run a team. For now, each person can only run one.",
  skills_name_any_case: why.sameSkill,
  skills_team_id_name_key: why.sameSkill,
  shifts_team_id_skill_id_fkey: why.skillInUse,
  shift_extra_skills_team_id_skill_id_fkey: why.skillInUse,
  shifts_pkey: why.gone,
  repairs_pkey: why.gone,
  no_double_booking: "Someone would be in two places at once. Reload the page and try again.",
  shifts_during_check: why.clocksChange,
};
/** Postgres's code for a time range that ends before it starts. */
const BACKWARDS_RANGE = "22000";

/** Runs a change, shows the new data, and explains any refusal. */
export async function save(change: () => Promise<unknown>): Promise<SaveResult> {
  await requireManager();
  try {
    await change();
  } catch (error) {
    const { constraint, code } = error as { constraint?: string; code?: string };
    const message =
      error instanceof Refusal
        ? error.message
        : code === BACKWARDS_RANGE
          ? why.clocksChange
          : constraint && databaseMessages[constraint];
    if (!message) throw error;
    return { ok: false, message };
  }
  refresh();
  return { ok: true };
}
