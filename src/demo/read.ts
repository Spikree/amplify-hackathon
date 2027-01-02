import { mostPast, type LeftEmpty, type OpenRepair, type PastRepair } from "@/repair/saved";
import { myWeeks, type MyShifts } from "@/rota/mine";
import { addDays, dayAt, mondayOf } from "@/rota/time";
import type { Rota } from "@/server/rota";
import type { Team } from "@/server/team";
import { overlaps } from "@/solver/rules";
import type { Id, Range } from "@/solver/types";
import { openRepair, timesAway, type Cafe } from "./cafe";

/** Reads the demo's cafe the way the server reads the database, so the same pages can show it. */

const iso = (time: number) => new Date(time).toISOString();
const isoOrNull = (time: number | null | undefined) => (time == null ? null : iso(time));
/** A time range, written like the database writes one. */
const rangeText = ({ start, end }: Range) => `["${iso(start)}","${iso(end)}")`;
const sooner = (a: Range & { id: Id }, b: Range & { id: Id }) =>
  a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1);
/** Capitals before small letters, like the database has them. */
const byName = (a: { id: Id; name: string }, b: { id: Id; name: string }) =>
  a.name === b.name ? (a.id < b.id ? -1 : 1) : a.name < b.name ? -1 : 1;

/** See server/team.ts. */
export const getTeam = ({ team, skills, staff, away, repairs, hours, invites }: Cafe, now: number): Team => ({
  ...team,
  skills: skills.toSorted(byName),
  staff: staff
    .filter(({ active }) => active)
    .sort(byName)
    .map(({ id, name, phone, email, agreedAt, maxWeekMinutes, skillIds, link }) => ({
      id,
      display_name: name,
      phone,
      email,
      contact_agreed_at: isoOrNull(agreedAt),
      max_week_minutes: maxWeekMinutes,
      link_made_at: isoOrNull(link?.madeAt),
      staff_skills: skillIds.map((skill_id) => ({ skill_id })),
      staff_windows: away
        .filter(({ staffId, end }) => staffId === id && end > now)
        .sort(sooner)
        .map((time) => ({ id: time.id, during: rangeText(time) })),
      absences: repairs
        .flatMap(({ id: incident_id, out }) =>
          out.flatMap(({ id: absence, staffId, range, cancelled }) =>
            staffId === id && !cancelled && range.end > now ? { incident_id, ...range, id: absence } : [],
          ),
        )
        .sort(sooner)
        .map(({ start, end, ...absence }) => ({ ...absence, during: rangeText({ start, end }) })),
    })),
  opening_hours: hours,
  team_invites: invites
    .filter(({ expires_at }) => Date.parse(expires_at) > now)
    .sort((a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at)),
});

/** See server/rota.ts. */
export function getRota({ shifts, versions }: Cafe, week: string, others: string[] = []): Rota {
  const weeks = new Set([week, ...others].flatMap((monday) => [addDays(monday, -7), monday, addDays(monday, 7)]));
  return {
    week,
    shifts: shifts.filter((shift) => weeks.has(shift.week)).sort(sooner),
    versions: Object.fromEntries(Object.entries(versions).filter(([monday]) => weeks.has(monday))),
  };
}

const outOf = (out: Cafe["repairs"][number]["out"]) =>
  out
    .map(({ id, staffId, range }) => ({ id, staffId, range }))
    .sort((a, b) => sooner({ id: a.id, ...a.range }, { id: b.id, ...b.range }));

/** See server/repairs.ts. */
export function getOpenRepair(cafe: Cafe, now: number): OpenRepair | null {
  const open = openRepair(cafe);
  if (!open) return null;
  const lately = now - 28 * 24 * 60 * 60_000;
  const covers: OpenRepair["covers"] = {};
  for (const { kind, at, staffId, shiftIds } of cafe.repairs.flatMap(({ steps }) => steps))
    if (kind === "cover_applied" && staffId && at > lately) covers[staffId] = (covers[staffId] ?? 0) + shiftIds.length;
  return {
    id: open.id,
    openedAt: open.openedAt,
    out: outOf(open.out.filter(({ cancelled }) => !cancelled)),
    wanted: cafe.shifts
      .filter(({ id }) => open.wanted.includes(id))
      .sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))
      .map(({ id, skillIds, start, end }) => ({ shiftId: id, skillIds, range: { start, end } })),
    answers: open.answers,
    covers,
  };
}

export const getLeftEmpty = ({ repairs }: Cafe, repairIds: Id[]): LeftEmpty[] =>
  repairs
    .filter(({ id }) => repairIds.includes(id))
    .flatMap(({ steps }) => steps)
    .flatMap(({ kind, staffId, shiftIds }) =>
      kind === "left_empty" && staffId ? shiftIds.map((shiftId) => ({ staffId, shiftId })) : [],
    );

export const getPastRepairs = ({ repairs }: Cafe): PastRepair[] =>
  repairs
    .flatMap(({ id, openedAt, coveredAt, closedAt, out, steps }) =>
      closedAt === null ? [] : { id, openedAt, coveredAt, closedAt, out: outOf(out), steps },
    )
    .sort((a, b) => b.openedAt - a.openedAt)
    .slice(0, mostPast);

/** See lib/me.ts. */
export function getMyShifts(cafe: Cafe, now: number, token: string): ({ ok: true } & MyShifts) | { ok: false } {
  const person = cafe.staff.find(({ link }) => link && link.token === token);
  if (!person) return { ok: false };
  const { name: team, timezone: zone, staff_weeks_ahead: ahead } = cafe.team;
  const today = dayAt(now, zone);
  const first = mondayOf(today);
  const last = addDays(first, ahead * 7);
  const before = addDays(first, -7);
  const away = timesAway(cafe, person.id);
  const shifts = cafe.shifts
    .filter(
      ({ staffId, week, end }) =>
        staffId === person.id && ((week >= first && week <= last) || (week === before && end > now)),
    )
    .sort(sooner)
    .map(({ skillIds, ...shift }) => ({
      ...shift,
      skills: cafe.skills.flatMap(({ id, name }) => (skillIds.includes(id) ? name : [])).sort(),
      out: away.some((range) => overlaps(range, shift)),
    }));
  const planned = [...new Set(cafe.shifts.map(({ week }) => week))];
  return { ok: true, name: person.name, team, today, weeks: myWeeks({ shifts, planned, first, ahead, zone, now }) };
}
