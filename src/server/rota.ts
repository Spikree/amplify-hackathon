import "server-only";
import { addDays, parseRange } from "@/rota/time";
import { inSkillOrder, type RotaShift } from "@/rota/week";
import { readAsManager } from "./team";

type SavedWeek = {
  week_start: string;
  version: number;
  shifts: {
    id: string;
    skill_id: string;
    shift_extra_skills: { skill_id: string }[];
    during: string;
    assignments: { staff_id: string }[];
  }[];
};

export type Rota = {
  week: string;
  /** This week's shifts, and the weeks on either side, which matter for rest and night shifts. */
  shifts: RotaShift[];
  /** Goes up each time a week changes, so a repair made from an old rota can be refused. */
  versions: Record<string, number>;
};

/** Every skill a shift needs. Its first is saved on the shift itself. */
export const skillsOf = (shift: { skill_id: string; shift_extra_skills: { skill_id: string }[] }) =>
  inSkillOrder([shift.skill_id, ...shift.shift_extra_skills.map(({ skill_id }) => skill_id)]);

/** `week` is a Monday, like "2027-01-04". `others` are more weeks to get, if a repair needs them. */
export async function getRota(week: string, others: string[] = []): Promise<Rota> {
  const weeks = new Set(
    [week, ...others].flatMap((monday) => [addDays(monday, -7), monday, addDays(monday, 7)]),
  );
  const query = new URLSearchParams({
    select: "week_start,version,shifts(id,skill_id,during,shift_extra_skills(skill_id),assignments(staff_id))",
    week_start: `in.(${[...weeks]})`,
    "shifts.order": "during,id",
  });
  const saved = await readAsManager<SavedWeek[]>(`rota_weeks?${query}`);
  return {
    week,
    shifts: saved.flatMap(({ week_start, shifts }) =>
      shifts.map(({ id, during, assignments, ...needs }) => ({
        id,
        week: week_start,
        skillIds: skillsOf(needs),
        staffId: assignments[0]?.staff_id ?? null,
        ...parseRange(during),
      })),
    ),
    versions: Object.fromEntries(saved.map(({ week_start, version }) => [week_start, version])),
  };
}
