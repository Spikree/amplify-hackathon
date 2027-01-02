import type { Absence, LeftEmpty, OpenRepair } from "@/repair/saved";
import type { Rota } from "@/server/rota";
import type { Team } from "@/server/team";
import { dayAt, mondayOf, parseRange } from "./time";
import type { RotaTeam } from "./week";

/** Turns what's saved into what the rota page shows, for the app and the demo. Pure logic. */

/** The week a link asks for, or this week if it doesn't name a real day this century. */
export function chooseWeek(asked: unknown, zone: string, now = Date.now()) {
  const thisWeek = mondayOf(dayAt(now, zone));
  const real = typeof asked === "string" && /^20\d\d-\d\d-\d\d$/.test(asked) && Date.parse(asked);
  return { now, thisWeek, week: real ? mondayOf(asked) : thisWeek };
}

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

/** The repairs that anyone who is still out was part of. */
export const repairsOut = ({ staff }: Team) =>
  staff.flatMap(({ absences }) => absences.map(({ incident_id }) => incident_id));

/** Everything the page needs, apart from how it was opened. */
export const rotaPage = ({
  saved,
  when,
  rota: { shifts, versions },
  repair,
  left,
}: {
  saved: Team;
  when: ReturnType<typeof chooseWeek>;
  rota: Rota;
  repair: OpenRepair | null;
  left: LeftEmpty[];
}) => ({
  ...when,
  team: rotaTeam(saved),
  shifts,
  absences: saved.staff.flatMap((person) =>
    person.absences.map(({ id, during }): Absence => ({ id, staffId: person.id, range: parseRange(during) })),
  ),
  left,
  // Phone numbers and emails only go to the browser when there's someone to call.
  open: repair
    ? {
        repair,
        versions,
        contacts: Object.fromEntries(saved.staff.map(({ id, phone, email }) => [id, { phone, email }])),
      }
    : undefined,
});
