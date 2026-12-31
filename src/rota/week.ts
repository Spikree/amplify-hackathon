import { fixedRules, gapBetween, pairRule, weekMinutes } from "@/solver/rules";
import type { Id, Range, Shift, SolveInput, Staff } from "@/solver/types";
import { clock, DAY, dayNames, hoursWords, minutesInto, minutesOf } from "./time";

/**
 * Works out what a saved week looks like, and what's wrong with it. Pure logic: it uses the
 * same rules as the repairs, so the two can't disagree.
 */

/** One place on a shift. A shift that needs two people is two of these. */
export type RotaShift = Range & {
  id: Id;
  /** The Monday of its week. */
  week: string;
  skillId: Id;
  /** Null when nobody is on it yet. */
  staffId: Id | null;
};

/** Monday is 1. If `closes` isn't after `opens`, it means the next day. */
export type OpeningHours = { weekday: number; opens: string; closes: string };

export type RotaPerson = {
  id: Id;
  name: string;
  skillIds: Id[];
  maxWeekMinutes: number;
  away: Range[];
};

export type RotaTeam = {
  zone: string;
  minRestMinutes: number;
  skills: { id: Id; name: string }[];
  staff: RotaPerson[];
  hours: OpeningHours[];
};

/** Clock minutes after midnight on `day`. Monday is 0. `to` can run into the next day. */
export type Slot = { day: number; from: number; to: number };
export type PlacedShift = RotaShift & Slot;

// ---------- The chart ----------

/** Puts each shift on the day it starts. Shifts from the weeks around get days outside 0 to 6. */
export const placeShifts = (shifts: RotaShift[], week: string, zone: string): PlacedShift[] =>
  shifts.map((shift) => {
    const start = minutesInto(week, shift.start, zone);
    const day = Math.floor(start / DAY);
    return {
      ...shift,
      day,
      from: start - day * DAY,
      to: minutesInto(week, shift.end, zone) - day * DAY,
    };
  });

/**
 * Groups things that share a key into blocks, then gives each block the first line with room,
 * so blocks on the same line never overlap.
 */
export function intoLines<T extends { from: number; to: number }>(
  items: T[],
  keyOf: (item: T) => string,
) {
  const blocks = new Map<string, { key: string; from: number; to: number; line: number; items: T[] }>();
  const ends: number[] = [];
  for (const item of items.toSorted((a, b) => a.from - b.from)) {
    const key = keyOf(item);
    const same = blocks.get(key);
    if (same) {
      same.items.push(item);
      continue;
    }
    const free = ends.findIndex((end) => end <= item.from);
    const line = free < 0 ? ends.length : free;
    ends[line] = item.to;
    blocks.set(key, { key, from: item.from, to: item.to, line, items: [item] });
  }
  return [...blocks.values()];
}

/** The whole hours the chart covers. After midnight is 25, 26 and so on. */
export function chartHours(shifts: Slot[], hours: OpeningHours[]) {
  const times = [...shifts, ...hours.map(openSlot)];
  if (!times.length) return { from: 8, to: 18 };
  return {
    from: Math.floor(Math.min(...times.map(({ from }) => from)) / 60),
    to: Math.ceil(Math.max(...times.map(({ to }) => to)) / 60),
  };
}

// ---------- Opening hours ----------

export function openSlot({ weekday, opens, closes }: OpeningHours): Slot {
  const [from, to] = [minutesOf(opens), minutesOf(closes)];
  return { day: weekday - 1, from, to: to > from ? to : to + DAY };
}

/** Opening time with nobody working. An empty place on the rota doesn't count as somebody. */
export function openGaps(hours: OpeningHours[], shifts: PlacedShift[]): Slot[] {
  const working = shifts
    .filter(({ staffId }) => staffId)
    .map(({ day, from, to }) => ({ from: day * DAY + from, to: day * DAY + to }))
    .sort((a, b) => a.from - b.from);
  return hours
    .map(openSlot)
    .sort((a, b) => a.day - b.day)
    .flatMap(({ day, from, to }) => {
      const midnight = day * DAY;
      const gaps: Slot[] = [];
      let covered = from;
      for (const shift of working) {
        const start = Math.min(shift.from - midnight, to);
        if (start > covered) gaps.push({ day, from: covered, to: start });
        covered = Math.max(covered, shift.to - midnight);
      }
      if (covered < to) gaps.push({ day, from: covered, to });
      return gaps;
    });
}

// ---------- What needs attention ----------

export type Problem = {
  kind: "gap" | "empty" | "away" | "rest" | "skill" | "hours";
  text: string;
  /** The days it's on. Hours belong to the whole week, so they have none. */
  days: number[];
  /** The shift that would fix it. */
  shiftId?: Id;
  /** When someone is needed, if there's no shift yet. The same times on several days are one gap. */
  gap?: { from: number; to: number };
};

/** Someone's details, the way the rules want them. */
const asStaff = ({ id, name, skillIds, maxWeekMinutes, away }: RotaPerson): Staff => ({
  id,
  name,
  skillIds,
  maxWeekMinutes,
  recentCovers: 0,
  unavailable: away,
  volunteerWindows: [],
});
const asShift = ({ id, skillId, week, start, end }: RotaShift): Shift => ({
  id,
  skillId,
  weekKey: week,
  start,
  end,
});
const inHours = (minutes: number) => Math.round(minutes / 6) / 10;
const count = (hours: number) => `${hours} ${hours === 1 ? "hour" : "hours"}`;
const restWords = (hours: number) => (hours === 1 ? "1 hour’s" : `${hours} hours’`);

const list = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** Someone's planned minutes for one week. */
export const plannedMinutes = (shifts: RotaShift[], staffId: Id, week: string) =>
  weekMinutes(shifts.filter((shift) => shift.staffId === staffId).map(asShift), week);

/**
 * Everything a manager should look at, most urgent first. These are warnings: they never stop
 * a shift being saved. `shifts` should include the weeks on either side, for rest between them.
 */
export function findProblems({
  week,
  team,
  shifts,
  now,
}: {
  week: string;
  team: RotaTeam;
  shifts: RotaShift[];
  /** Anything that finished before this is left out. */
  now: number;
}): Problem[] {
  const placed = placeShifts(shifts, week, team.zone);
  const shown = placed.filter((shift) => shift.week === week && shift.end > now);
  const skillName = (id: Id) => team.skills.find((skill) => skill.id === id)?.name ?? "A skill";
  const nowMinutes = minutesInto(week, now, team.zone);

  const stillToCome = openGaps(team.hours, placed).filter(({ day, to }) => day * DAY + to > nowMinutes);
  const gaps = Object.values(Object.groupBy(stillToCome, ({ from, to }) => `${from} ${to}`)).map(
    (same): Problem => {
      const [{ from, to }] = same!;
      const days = same!.map(({ day }) => day);
      const when = to - from >= DAY ? "all day" : `from ${hoursWords(from, to)}`;
      const on = days.length === 7 ? "every day" : `on ${list(days.map((day) => dayNames[day]))}`;
      return { kind: "gap", text: `Nobody is working ${when} ${on}`, days, gap: { from, to } };
    },
  );

  const empty = shown.filter(({ staffId }) => !staffId).sort((a, b) => a.start - b.start);
  const empties = Object.values(
    Object.groupBy(empty, ({ skillId, start, end }) => `${skillId} ${start} ${end}`),
  ).map((places): Problem => {
    const [{ id, skillId, day, from, to }] = places!;
    const needs = places!.length === 1 ? "someone" : `${places!.length} people`;
    return {
      kind: "empty",
      text: `${skillName(skillId)} on ${dayNames[day]}, ${hoursWords(from, to)}, needs ${needs}`,
      days: [day],
      shiftId: id,
    };
  });

  const input: SolveInput = {
    now: -Infinity,
    minRestMinutes: team.minRestMinutes,
    staff: [],
    shifts: [],
    assignments: [],
    absences: [],
    excludedStaffIds: [],
    lockedChanges: [],
    maxChainLength: 0,
    timeLimitMs: 0,
  };
  const people = team.staff.flatMap((person): Problem[] => {
    const own = placed.filter(({ staffId }) => staffId === person.id).sort((a, b) => a.start - b.start);
    const staff = asStaff(person);
    const { name } = person;
    const found = own.flatMap((shift, index): Problem[] => {
      if (shift.week !== week || shift.end <= now) return [];
      const at = { days: [shift.day], shiftId: shift.id };
      const when = `${dayNames[shift.day]} from ${hoursWords(shift.from, shift.to)}`;
      const broken = fixedRules(staff, asShift(shift), input);
      const problems: Problem[] = [];
      if (broken.includes("UNAVAILABLE"))
        problems.push({
          ...at,
          kind: "away",
          text: `${name} is away on ${dayNames[shift.day]}, but is on ${skillName(shift.skillId)} from ${hoursWords(shift.from, shift.to)}`,
        });
      const before = own[index - 1];
      if (before && pairRule(before, shift, team.minRestMinutes) === "REST")
        problems.push({
          ...at,
          kind: "rest",
          text: `${name} only has ${restWords(inHours(gapBetween(before, shift)))} rest before ${dayNames[shift.day]} at ${clock(shift.from)}`,
        });
      if (broken.includes("MISSING_SKILL"))
        problems.push({
          ...at,
          kind: "skill",
          text: `${name} doesn’t have ${skillName(shift.skillId)}, for ${when}`,
        });
      return problems;
    });
    const total = weekMinutes(own.map(asShift), week);
    if (total > person.maxWeekMinutes)
      found.push({
        kind: "hours",
        days: [],
        text: `${name} has ${count(inHours(total))} this week, over their limit of ${inHours(person.maxWeekMinutes)}`,
      });
    return found;
  });

  const order: Problem["kind"][] = ["gap", "empty", "away", "rest", "skill", "hours"];
  return [...gaps, ...empties, ...people].sort(
    (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (a.days[0] ?? 7) - (b.days[0] ?? 7),
  );
}
