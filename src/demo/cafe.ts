import type { Absence, Answer, Step } from "@/repair/saved";
import type { OpeningHours, RotaShift } from "@/rota/week";
import type { Invite, Skill, Team, TeamManager } from "@/server/team";
import { overlaps } from "@/solver/rules";
import type { Id, Range } from "@/solver/types";

/**
 * Everything that's saved about the demo's cafe. It stands in for the database, but it's kept in
 * the visitor's browser. team.ts, rota.ts and repairs.ts change it, and read.ts reads it.
 */
export type Cafe = {
  /** When this copy was made, on the visitor's own clock. Resetting the demo makes a new one. */
  madeAt: number;
  /** What time it was at the cafe when something last changed. */
  at: number;
  team: Omit<Team, "skills" | "staff" | "opening_hours" | "team_invites">;
  /** The manager whoever is trying the demo is logged in as. */
  you: string;
  managers: TeamManager[];
  invites: Invite[];
  skills: Skill[];
  staff: CafePerson[];
  away: TimeAway[];
  hours: OpeningHours[];
  /** Goes up each time a week changes, so a repair made from an old rota can be refused. */
  versions: Record<string, number>;
  shifts: RotaShift[];
  /** Every time cover was needed. At most one of them is still open. */
  repairs: CafeRepair[];
  /** The tips that have been closed. */
  closedTips: string[];
};

export type CafePerson = {
  id: Id;
  name: string;
  phone: string | null;
  email: string | null;
  /** When they agreed to be contacted about cover. */
  agreedAt: number | null;
  maxWeekMinutes: number;
  skillIds: Id[];
  link: { token: string; madeAt: number } | null;
  /** False once they've been removed. Old rotas still point to them. */
  active: boolean;
};
export type TimeAway = Range & { id: Id; staffId: Id };
export type CafeRepair = {
  id: Id;
  openedAt: number;
  coveredAt: number | null;
  /** Null while someone is still looking for cover. */
  closedAt: number | null;
  /** `cancelled` means they could come in after all. */
  out: (Absence & { cancelled: boolean })[];
  /** Empty shifts that need someone. */
  wanted: Id[];
  answers: Answer[];
  steps: Step[];
  /** The change to the rota that finished it, so sending that twice only does it once. */
  appliedId: Id | null;
};

export const openRepair = ({ repairs }: Cafe) => repairs.find(({ closedAt }) => closedAt === null);

/** Someone who is still on the team. */
export const personIn = ({ staff }: Cafe, staffId: Id | null) =>
  staff.find(({ id, active }) => active && id === staffId);

/** Whenever someone can't work, whether it's time away or they're marked as out. */
export const timesAway = ({ away, repairs }: Cafe, staffId: Id): Range[] => [
  ...away.filter((time) => time.staffId === staffId),
  ...repairs.flatMap(({ out }) =>
    out.flatMap((absence) => (absence.staffId === staffId && !absence.cancelled ? absence.range : [])),
  ),
];

/** Whether someone is on another shift at the same time. */
export const isBusy = ({ shifts }: Cafe, staffId: Id, during: Range & { id?: Id }) =>
  shifts.some((shift) => shift.staffId === staffId && shift.id !== during.id && overlaps(shift, during));

/** Marks these weeks as changed. */
export function bumpWeeks({ versions }: Cafe, weeks: Iterable<string>) {
  for (const week of new Set(weeks)) versions[week] = (versions[week] ?? 0) + 1;
}
