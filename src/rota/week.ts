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
  /** What the people on the shift need between them. Always in one order, so shifts can be compared. */
  skillIds: Id[];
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
  /** Time away, and any time they've been marked as out. */
  away: Range[];
  /** They've said it's OK to ask them about covering shifts. */
  canAsk: boolean;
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

/** Puts things with the same key together. Object.groupBy isn't on iPhones before iOS 17.4. */
export function groupBy<T>(items: T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const same = groups.get(keyOf(item));
    if (same) same.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return [...groups.values()];
}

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
 * so blocks on the same line never overlap. The longest of those that start together goes first.
 * `lines` is how many a block shares its time with, counting its own, to share out the space.
 */
export function intoLines<T extends { from: number; to: number }>(items: T[], keyOf: (item: T) => string) {
  const blocks = new Map<
    string,
    { key: string; from: number; to: number; line: number; items: T[]; around: { lines: number } }
  >();
  const ends: number[] = [];
  let around = { lines: 0 };
  const order = (a: T, b: T) => a.from - b.from || b.to - a.to || keyOf(a).localeCompare(keyOf(b));
  for (const item of items.toSorted(order)) {
    const key = keyOf(item);
    const same = blocks.get(key);
    if (same) {
      same.items.push(item);
      continue;
    }
    // With nothing left over from before, the lines are free to be shared out again.
    if (ends.every((end) => end <= item.from)) around = { lines: 0 };
    const free = ends.findIndex((end) => end <= item.from);
    const line = free < 0 ? ends.length : free;
    ends[line] = item.to;
    around.lines = Math.max(around.lines, line + 1);
    blocks.set(key, { key, from: item.from, to: item.to, line, items: [item], around });
  }
  return [...blocks.values()].map(({ around, ...block }) => ({ ...block, lines: around.lines }));
}

/** The whole hours the chart covers, with some to spare. After midnight is 25, 26 and so on. */
export function chartHours(shifts: Slot[], hours: OpeningHours[], spare = 0) {
  const times = [...shifts, ...hours.map(openSlot)];
  // Until opening hours are set, most of the day has to be within reach.
  if (spare && !hours.length) times.push({ day: 0, from: 7 * 60, to: 22 * 60 });
  if (!times.length) times.push({ day: 0, from: 8 * 60, to: 18 * 60 });
  return {
    from: Math.max(0, Math.floor(Math.min(...times.map(({ from }) => from)) / 60) - spare),
    to: Math.ceil(Math.max(...times.map(({ to }) => to)) / 60) + spare,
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
  /** It's about everyone on that shift, not one person. */
  together?: boolean;
  /** When someone is needed, if there's no shift yet. The same times on several days are one gap. */
  gap?: { from: number; to: number };
};

/** Someone's details, the way the rules want them. */
export const asStaff = ({ id, name, skillIds, maxWeekMinutes, away }: RotaPerson): Staff => ({
  id,
  name,
  skillIds,
  maxWeekMinutes,
  recentCovers: 0,
  unavailable: away,
  volunteerWindows: [],
});
export const asShift = ({ id, skillIds, week, start, end }: RotaShift): Shift => ({
  id,
  skillIds,
  weekKey: week,
  start,
  end,
});
/** What the rules need to know besides the people and their shifts. */
export const settingsOf = ({ minRestMinutes }: RotaTeam): SolveInput => ({
  now: -Infinity,
  minRestMinutes,
  staff: [],
  shifts: [],
  assignments: [],
  absences: [],
  wantedShiftIds: [],
  excludedStaffIds: [],
  lastResortIds: [],
  lockedChanges: [],
  maxChainLength: 0,
  timeLimitMs: 0,
});
export const inHours = (minutes: number) => Math.round(minutes / 6) / 10;
export const hourCount = (minutes: number) => {
  const hours = inHours(minutes);
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
};
/** "9 hours’", to go before "rest". */
export const restWords = (minutes: number) => `${hourCount(minutes)}’`.replace(/r’$/, "r’s");
export const skillName = ({ skills }: Pick<RotaTeam, "skills">, id: Id) =>
  skills.find((skill) => skill.id === id)?.name ?? "A skill";

/** "Keys and Till", in the order the team lists them. */
export const skillNames = (team: Pick<RotaTeam, "skills">, ids: Id[], word?: "or") =>
  list(team.skills.flatMap(({ id, name }) => (ids.includes(id) ? name : [])), word) || "A skill";

/** One order for a shift's skills, whatever order they were picked in. */
export const inSkillOrder = (ids: Iterable<Id>) => [...new Set(ids)].sort();

export const list = (items: string[], word = "and") =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`;

/** Places with the same skills and times are one shift, so they share this. */
export const shiftKey = ({ skillIds, start, end }: Range & { skillIds: Id[] }) => `${skillIds} ${start} ${end}`;

/** The skills a shift needs that nobody on it has. */
export const skillsMissing = ({ staff }: RotaTeam, needed: Id[], on: (Id | null)[]) =>
  needed.filter((skillId) => !staff.some(({ id, skillIds }) => on.includes(id) && skillIds.includes(skillId)));

/**
 * Everything a manager should look at, most urgent first. These are warnings: they never stop
 * a shift being saved. `placed` should include the weeks on either side, for rest between them.
 */
export function findProblems({
  week,
  team,
  shifts: placed,
  now,
}: {
  week: string;
  team: RotaTeam;
  shifts: PlacedShift[];
  /** Anything that finished before this is left out. */
  now: number;
}): Problem[] {
  const shown = placed.filter((shift) => shift.week === week && shift.end > now);
  const nowMinutes = minutesInto(week, now, team.zone);

  const stillToCome = openGaps(team.hours, placed).filter(({ day, to }) => day * DAY + to > nowMinutes);
  const gaps = groupBy(stillToCome, ({ from, to }) => `${from} ${to}`).map((same): Problem => {
    const [{ from, to }] = same;
    const days = same.map(({ day }) => day);
    const when = to - from >= DAY ? "all day" : `from ${hoursWords(from, to)}`;
    const on = days.length === 7 ? "every day" : `on ${list(days.map((day) => dayNames[day]))}`;
    return { kind: "gap", text: `Nobody is working ${when} ${on}`, days, gap: { from, to } };
  });

  const empty = shown.filter(({ staffId }) => !staffId).sort((a, b) => a.start - b.start);
  const empties = groupBy(empty, shiftKey).map((places): Problem => {
    const [{ id, skillIds, day, from, to }] = places;
    const needs = places.length === 1 ? "someone" : `${places.length} people`;
    const missing = skillsMissing(
      team,
      skillIds,
      shown.flatMap((shift) => (shiftKey(shift) === shiftKey(places[0]) ? shift.staffId : [])),
    );
    const having = skillIds.length > 1 && missing.length ? ` with ${skillNames(team, missing)}` : "";
    return {
      kind: "empty",
      text: `${skillNames(team, skillIds)} on ${dayNames[day]}, ${hoursWords(from, to)}, needs ${needs}${having}`,
      days: [day],
      shiftId: id,
    };
  });

  // The people on a shift might not have everything it needs between them.
  const unskilled = groupBy(shown, shiftKey).flatMap((places): Problem[] => {
    const [{ id, skillIds, day, from, to }] = places;
    const missing = skillsMissing(team, skillIds, places.map(({ staffId }) => staffId));
    // An empty place might be for whoever has it. If nobody has any of them, each person is listed.
    if (!missing.length || missing.length === skillIds.length || places.some(({ staffId }) => !staffId)) return [];
    return [
      {
        kind: "skill",
        text: `Nobody on ${skillNames(team, skillIds)} on ${dayNames[day]}, ${hoursWords(from, to)}, has ${skillNames(team, missing, "or")}`,
        days: [day],
        shiftId: id,
        together: true,
      },
    ];
  });

  const settings = settingsOf(team);
  const people = team.staff.flatMap((person): Problem[] => {
    const own = placed.filter(({ staffId }) => staffId === person.id).sort((a, b) => a.start - b.start);
    const staff = asStaff(person);
    const { name } = person;
    const found = own.flatMap((shift, index): Problem[] => {
      if (shift.week !== week || shift.end <= now) return [];
      const at = { days: [shift.day], shiftId: shift.id };
      const when = `${dayNames[shift.day]} from ${hoursWords(shift.from, shift.to)}`;
      const broken = fixedRules(staff, asShift(shift), settings);
      const problems: Problem[] = [];
      if (broken.includes("UNAVAILABLE"))
        problems.push({
          ...at,
          kind: "away",
          text: `${name} is away on ${dayNames[shift.day]}, but is on ${skillNames(team, shift.skillIds)} from ${hoursWords(shift.from, shift.to)}`,
        });
      const before = own[index - 1];
      if (before && pairRule(before, shift, team.minRestMinutes) === "REST")
        problems.push({
          ...at,
          kind: "rest",
          text: `${name} only has ${restWords(gapBetween(before, shift))} rest before ${dayNames[shift.day]} at ${clock(shift.from)}`,
        });
      if (broken.includes("MISSING_SKILL"))
        problems.push({
          ...at,
          kind: "skill",
          text: `${name} doesn’t have ${skillNames(team, shift.skillIds, "or")}, for ${when}`,
        });
      return problems;
    });
    const total = weekMinutes(own.map(asShift), week);
    if (total > person.maxWeekMinutes)
      found.push({
        kind: "hours",
        days: [],
        text: `${name} has ${hourCount(total)} this week, over their limit of ${inHours(person.maxWeekMinutes)}`,
      });
    return found;
  });

  const order: Problem["kind"][] = ["gap", "empty", "away", "rest", "skill", "hours"];
  return [...gaps, ...empties, ...unskilled, ...people].sort(
    (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (a.days[0] ?? 7) - (b.days[0] ?? 7),
  );
}
