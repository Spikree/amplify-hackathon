import "server-only";
import { addDays, dayAt, mondayOf, parseRange } from "@/rota/time";
import { inSkillOrder, type RotaShift, type RotaTeam } from "@/rota/week";
import { readAsManager, type Team } from "./team";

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

/** The parts of a team that a rota is checked against. No phone numbers or emails. */
export const rotaTeam = (team: Team): RotaTeam => ({
  zone: team.timezone,
  minRestMinutes: team.min_rest_minutes,
  skills: team.skills,
  hours: team.opening_hours,
  staff: team.staff.map((person) => ({
    id: person.id,
    name: person.display_name,
    skillIds: person.staff_skills.map(({ skill_id }) => skill_id),
    maxWeekMinutes: person.max_week_minutes,
    away: [...person.staff_windows, ...person.absences].map(({ during }) => parseRange(during)),
    canAsk: person.contact_agreed_at !== null,
  })),
});

/** The week a link asks for, or this week if it doesn't name a real day this century. */
export function chooseWeek(asked: unknown, zone: string) {
  const now = Date.now();
  const thisWeek = mondayOf(dayAt(now, zone));
  const real = typeof asked === "string" && /^20\d\d-\d\d-\d\d$/.test(asked) && Date.parse(asked);
  return { now, thisWeek, week: real ? mondayOf(asked) : thisWeek };
}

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
