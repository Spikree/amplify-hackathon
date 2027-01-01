import { gainRules, gapBetween, weekMinutes } from "@/solver/rules";
import type { Id, RuleCode } from "@/solver/types";
import { addDays, DAY, dayNames, hoursWords, instantAt } from "./time";
import {
  asShift,
  asStaff,
  groupBy,
  hourCount,
  inHours,
  inSkillOrder,
  openGaps,
  openSlot,
  restWords,
  settingsOf,
  skillNames,
  type PlacedShift,
  type RotaTeam,
  type Slot,
} from "./week";

/**
 * Every way to change a week. Dragging, tapping and the side panel all end up as a list of
 * changes made here, so they follow the same rules and can all be undone. Pure logic.
 */

/** One place on a shift, in clock times. */
export type Place = Slot & { id: Id; skillIds: Id[]; staffId: Id | null };

/**
 * One place before and after. With nothing before it's new, and with nothing after it's gone.
 * Knowing both means it can be undone, and refused if another manager got there first.
 */
export type Change = { before: Place | null; after: Place | null };

/** A week as it looks now. `shifts` includes the weeks on either side. */
export type Week = { week: string; team: RotaTeam; shifts: PlacedShift[] };

// ---------- Helpers ----------

/** Dragging moves things by this many minutes at a time. */
const STEP = 15;
/** New shifts start on the hour or half hour. */
const NEW_STEP = 30;
/** How long a new shift is until the team has a usual length. */
const FIRST_LENGTH = 8 * 60;

const round = (minutes: number, step: number) => Math.round(minutes / step) * step;
const within = (low: number, value: number, high: number) => Math.max(low, Math.min(value, high));
const newId = () => crypto.randomUUID();

export const asPlace = ({ id, skillIds, staffId, day, from, to }: PlacedShift): Place => ({
  id,
  skillIds,
  staffId,
  day,
  from,
  to,
});
const nameOf = (team: RotaTeam, staffId: Id | null) =>
  team.staff.find(({ id }) => id === staffId)?.name ?? "Someone";
/** "Till on Monday, 9am to 5pm" */
export const shiftWords = (team: RotaTeam, { skillIds, day, from, to }: Omit<Place, "id" | "staffId">) =>
  `${skillNames(team, skillIds)} on ${dayNames[day]}, ${hoursWords(from, to)}`;

/** Places with the same skills and times are one shift. */
const sameTimes = (a: Omit<Place, "id" | "staffId">, b: Omit<Place, "id" | "staffId">) =>
  `${a.skillIds}` === `${b.skillIds}` && a.day === b.day && a.from === b.from && a.to === b.to;

/** Every place on the shift that this place belongs to. */
export function shiftWith({ week, shifts }: Week, placeId: Id): Place[] {
  const one = shifts.find(({ id }) => id === placeId);
  if (!one) return [];
  return shifts.filter((shift) => shift.week === week && sameTimes(shift, one)).map(asPlace);
}

// ---------- Making changes ----------

/** The week once these changes are made. Making them twice is the same as making them once. */
export function applyChanges({ week, team, shifts }: Week, changes: Change[]): PlacedShift[] {
  const next = new Map(shifts.map((shift) => [shift.id, shift]));
  for (const { before, after } of changes) {
    if (after) {
      const day = addDays(week, after.day);
      next.set(after.id, {
        ...after,
        week,
        start: instantAt(day, after.from, team.zone),
        end: instantAt(day, after.to, team.zone),
      });
    } else if (before) next.delete(before.id);
  }
  return [...next.values()];
}

export const undoOf = (changes: Change[]): Change[] =>
  changes.map(({ before, after }) => ({ before: after, after: before })).reverse();

export const removeAll = (places: Place[]): Change[] =>
  places.map((before) => ({ before, after: null }));

/** Someone comes off a shift. Their place can stay, for someone else to fill. */
export const takeOff = (place: Place, keep: boolean): Change => ({
  before: place,
  after: keep ? { ...place, staffId: null } : null,
});

/** Someone goes on a shift. They take an empty place if there is one. */
function putOn(places: Place[], staffId: Id): Change {
  const spare = places.find((place) => !place.staffId);
  return spare
    ? { before: spare, after: { ...spare, staffId } }
    : { before: null, after: { ...places[0], id: newId(), staffId } };
}

/**
 * What the side panel's form says a shift should be. `places` is the shift being changed, if it
 * isn't new. Whoever stays on it keeps the same place. On a new one, people go in any places in
 * `spare` that are for the same times and need nothing more.
 */
export function writeShift({
  places = [],
  days,
  skillIds,
  from,
  to,
  staffIds,
  empty,
  spare = [],
}: {
  places?: Place[];
  days: number[];
  skillIds: Id[];
  from: number;
  to: number;
  staffIds: Id[];
  /** Places to fill later. */
  empty: number;
  /** Places that are empty now. */
  spare?: Place[];
}): Change[] {
  const left = places.filter(({ staffId }) => !staffId || !staffIds.includes(staffId));
  const unfilled = [...spare];
  /** An empty place that this would fill. */
  const filled = (day: number) => {
    const at = unfilled.findIndex(
      (place) =>
        sameTimes({ ...place, skillIds: [] }, { skillIds: [], day, from, to }) &&
        place.skillIds.every((id) => skillIds.includes(id)),
    );
    return at < 0 ? undefined : unfilled.splice(at, 1)[0];
  };
  const wanted = days.flatMap((day) =>
    [...staffIds, ...Array<null>(empty).fill(null)].map((staffId): Change => {
      const before =
        (staffId && places.find((place) => place.staffId === staffId)) ||
        left.shift() ||
        (staffId && filled(day)) ||
        null;
      return { before, after: { id: before?.id ?? newId(), skillIds: inSkillOrder(skillIds), staffId, day, from, to } };
    }),
  );
  return [...wanted, ...removeAll(left)].filter(
    ({ before, after }) => !before || !after || before.staffId !== after.staffId || !sameTimes(before, after),
  );
}

/** The same shift somewhere else as well. Whoever can't work then is left off the copy. */
export const copyShift = (now: Week, places: Place[], slot: Slot): Change[] =>
  places.map((place) => {
    const after = { ...place, ...slot, id: newId() };
    return { before: null, after: canWork(now, after) ? after : { ...after, staffId: null } };
  });

/**
 * Gives other days the same shifts as this one. They keep what they already have, so copying a
 * day twice adds nothing. Whoever can't work then is left off.
 */
export function copyDay(now: Week, day: number, days: number[]): Change[] {
  const own = now.shifts.filter((shift) => shift.week === now.week).map(asPlace);
  const groups = groupBy(
    own.filter((place) => place.day === day),
    ({ skillIds, from, to }) => `${skillIds} ${from} ${to}`,
  );
  const all: Change[] = [];
  let shifts = now.shifts;
  for (const target of days)
    for (const group of groups) {
      const model = { ...group[0], day: target, staffId: null };
      const there = own.filter((place) => sameTimes(place, model));
      const places: { before: Place | null; after: Place }[] = there
        .filter(({ staffId }) => !staffId)
        .map((place) => ({ before: place, after: place }));
      for (let extra = group.length - there.length; extra > 0; extra--)
        places.push({ before: null, after: { ...model, id: newId() } });
      for (const { staffId } of group) {
        const place = places.find(({ after }) => !after.staffId);
        if (!place || !staffId || there.some((other) => other.staffId === staffId)) continue;
        const after = { ...place.after, staffId };
        if (canWork({ ...now, shifts }, after)) place.after = after;
      }
      const made = places.filter(({ before, after }) => before !== after);
      shifts = applyChanges({ ...now, shifts }, made);
      all.push(...made);
    }
  return all;
}

// ---------- Checking who can work ----------

export type Issue = { staffId: Id; name: string; rule: RuleCode; day: number; note: string };

/** Worst first. Only an overlap stops a change. */
const worst: RuleCode[] = ["OVERLAP", "UNAVAILABLE", "MISSING_SKILL", "REST", "MAX_HOURS"];

/** Every rule these changes would break, for whoever they put on a shift. */
export function issuesWith({ week, team, shifts }: Week, changes: Change[]): Issue[] {
  const touched = new Set(changes.map(({ before, after }) => (before ?? after)!.id));
  const changed = applyChanges({ week, team, shifts: [] }, changes);
  const next = [...shifts.filter(({ id }) => !touched.has(id)), ...changed];
  return changed
    .flatMap((shift): Issue[] => {
      const person = team.staff.find(({ id }) => id === shift.staffId);
      if (!person) return [];
      const others = next.filter(({ id, staffId }) => staffId === person.id && id !== shift.id).map(asShift);
      return gainRules(asStaff(person), asShift(shift), others, settingsOf(team)).map((rule) => ({
        staffId: person.id,
        name: person.name,
        rule,
        day: shift.day,
        note: {
          OVERLAP: "Already working then",
          UNAVAILABLE: "Away then",
          MISSING_SKILL: `Doesn’t have ${skillNames(team, shift.skillIds, "or")}`,
          REST: `Only ${restWords(
            Math.min(...others.map((other) => gapBetween(other, shift)).filter((gap) => gap >= 0)),
          )} rest`,
          MAX_HOURS: `${inHours(weekMinutes([asShift(shift), ...others], week))} of ${inHours(person.maxWeekMinutes)} hours`,
        }[rule as "OVERLAP" | "UNAVAILABLE" | "MISSING_SKILL" | "REST" | "MAX_HOURS"],
      }));
    })
    .sort((a, b) => worst.indexOf(a.rule) - worst.indexOf(b.rule));
}

/** Bigger is better, for putting whoever suits a shift best first. */
export const fitRank = ([first]: Issue[]) => (first ? worst.indexOf(first.rule) : worst.length);

/** Why these changes can't be saved, if they can't. Nobody can be in two places at once. */
export function refusalOf(issues: Issue[]): string | undefined {
  const clash = issues.find(({ rule }) => rule === "OVERLAP");
  return clash && `${clash.name} is already working at that time on ${dayNames[clash.day]}.`;
}

/** Whether to bring someone along when a shift is copied. */
function canWork(now: Week, place: Place) {
  if (!now.team.staff.some(({ id }) => id === place.staffId)) return false;
  const issues = issuesWith(now, [{ before: null, after: place }]);
  return !issues.some(({ rule }) => rule === "OVERLAP" || rule === "UNAVAILABLE");
}

/** Everyone's planned minutes this week. */
export function minutesByPerson({ week, shifts }: Week): Map<Id, number> {
  const total = new Map<Id, number>();
  for (const { week: other, staffId, start, end } of shifts)
    if (staffId && other === week) total.set(staffId, (total.get(staffId) ?? 0) + (end - start) / 60_000);
  return total;
}

/** How a shift suits someone: they're on it, they can do it, it breaks a rule, or they're busy. */
export type Fit = "on" | "free" | "warned" | "busy";

/** How each place this week suits someone. `leaving` is the place they'd come from. */
export function fitsFor({ week, team, shifts }: Week, staffId: Id, leaving?: Id): Map<Id, Fit> {
  const person = team.staff.find(({ id }) => id === staffId);
  const fits = new Map<Id, Fit>();
  if (!person) return fits;
  const own = shifts.filter((shift) => shift.staffId === staffId && shift.id !== leaving).map(asShift);
  const settings = settingsOf(team);
  for (const shift of shifts) {
    if (shift.week !== week) continue;
    const rules = shift.staffId === staffId ? [] : gainRules(asStaff(person), asShift(shift), own, settings);
    fits.set(
      shift.id,
      shift.staffId === staffId ? "on" : rules.includes("OVERLAP") ? "busy" : rules.length ? "warned" : "free",
    );
  }
  return fits;
}

// ---------- New shifts ----------

/** How long this team's shifts usually are. */
function usualLength(shifts: PlacedShift[]) {
  const counts = new Map<number, number>();
  for (const { from, to } of shifts) counts.set(to - from, (counts.get(to - from) ?? 0) + 1);
  const [[length] = [FIRST_LENGTH]] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  return length;
}

/** After midnight belongs to the next day. Past the end of the week, it starts just before. */
export const onItsDay = ({ day, from, to }: Slot): Slot =>
  from < DAY
    ? { day, from, to }
    : day < 6
      ? { day: day + 1, from: from - DAY, to: to - DAY }
      : { day, from: DAY - NEW_STEP, to };

/** A new shift for a point on the chart: it fills a short gap exactly, and stops at closing time. */
export function slotAt({ team, shifts }: Week, day: number, at: number): Slot {
  const usual = usualLength(shifts);
  const gap = openGaps(team.hours, shifts).find((gap) => gap.day === day && gap.from <= at && at < gap.to);
  if (gap && gap.to - gap.from <= usual) return onItsDay(gap);
  const from = Math.floor(at / NEW_STEP) * NEW_STEP;
  const open = team.hours.map(openSlot).find((slot) => slot.day === day);
  if (!open || from >= open.to || from + usual <= open.to) return onItsDay({ day, from, to: from + usual });
  return onItsDay({ day, from: Math.min(from, open.to - 60), to: open.to });
}

/** The skills to offer for a new shift: someone's own, or all of them. */
export function skillChoices(team: RotaTeam, staffId?: Id) {
  const own = team.staff.find(({ id }) => id === staffId)?.skillIds ?? [];
  return own.length ? team.skills.filter(({ id }) => own.includes(id)) : team.skills;
}

// ---------- Dragging and tapping ----------

/** What's in someone's hand. */
export type Held =
  /** Someone, from the team list or from a shift they're on. */
  | { kind: "person"; staffId: Id; from?: Place }
  /** A whole shift. `grip` is how many minutes into it the pointer is. */
  | { kind: "shift"; places: Place[]; grip: number }
  /** One end of a shift. A finger is seldom right on it, so `grip` is how many minutes past it. */
  | { kind: "end"; places: Place[]; end: "from" | "to"; grip?: number }
  /** A new shift being drawn, which might already be for someone. */
  | { kind: "draw"; day: number; at: number; staffId?: Id };

/** What's under it. `at` is in clock minutes, like a shift's times. */
export type Spot =
  | { on: "team" }
  | { on: "shift"; placeId: Id }
  | { on: "time"; day: number; at: number };

/** What letting go here would do. */
export type Plan = {
  /** What to mark: a time, a shift, or the team list. */
  where: Slot | Id | "team";
  /** What to save. Left out when a new shift still needs its skills. */
  changes?: Change[];
  words: string;
  /** Said once it's done, for anyone who can't see it. */
  done: string;
  /** Rules it would break. They don't stop it. */
  warnings: string[];
  /** Why it can't be done. */
  refusal?: string;
};

/** Adds what's wrong with a plan. Anything that was already wrong isn't said again. */
function judged(
  now: Week,
  plan: Omit<Plan, "warnings" | "refusal">,
  changes = plan.changes ?? [],
): Plan {
  const said = ({ staffId, note }: Issue) => `${staffId} ${note}`;
  const old = new Set(
    issuesWith(now, changes.flatMap(({ before }) => (before ? { before, after: before } : []))).map(said),
  );
  // Until a new shift has a skill, nobody can be missing it.
  const issues = issuesWith(now, changes).filter(
    (issue) => !old.has(said(issue)) && (plan.changes || issue.rule !== "MISSING_SKILL"),
  );
  const several = new Set(changes.flatMap(({ after }) => after?.staffId ?? [])).size > 1;
  return {
    ...plan,
    refusal: refusalOf(issues),
    warnings: issues.map(({ name, note }) =>
      several ? `${name}: ${note[0].toLowerCase()}${note.slice(1)}` : note,
    ),
  };
}

/** A new shift, for someone or for nobody yet. `leave` takes them off the one they came from. */
export function planNew(
  now: Week,
  slot: Slot,
  { staffId, skillIds, leave = [] }: { staffId?: Id; skillIds?: Id[]; leave?: Change[] } = {},
): Plan {
  const { team } = now;
  const choices = skillChoices(team, staffId);
  const chosen = skillIds ?? (choices.length === 1 ? [choices[0].id] : undefined);
  const place = { id: newId(), skillIds: inSkillOrder(chosen ?? [choices[0].id]), staffId: staffId ?? null, ...slot };
  const changes = [...leave, { before: null, after: place }];
  const plan = {
    where: slot,
    changes: chosen ? changes : undefined,
    words: `New shift on ${dayNames[slot.day]}, ${hoursWords(slot.from, slot.to)}`,
    done: `${staffId ? `${nameOf(team, staffId)} is on ` : "Added "}${shiftWords(team, place)}.`,
  };
  return judged(now, plan, changes);
}

/** An empty place at this time that someone has a skill for, on a shift they aren't on yet. */
const emptyFor = (now: Week, staffId: Id, isThen: (place: Slot) => boolean) =>
  now.shifts.find(
    (shift) =>
      shift.week === now.week &&
      !shift.staffId &&
      isThen(shift) &&
      now.team.staff.some(({ id, skillIds }) => id === staffId && skillIds.some((skill) => shift.skillIds.includes(skill))) &&
      !shiftWith(now, shift.id).some((place) => place.staffId === staffId),
  );

/**
 * What would happen if `held` was let go on `spot`, or null for nothing. `copy` leaves the
 * original where it is. `tapping` takes someone off a shift they're already on. `skillIds` is for
 * a new shift. `isExtra` says whether a place was only made for whoever is on it, so that it
 * goes when they do.
 */
export function planFor(
  now: Week,
  held: Held,
  spot: Spot,
  {
    copy = false,
    tapping = false,
    skillIds,
    isExtra = () => false,
  }: { copy?: boolean; tapping?: boolean; skillIds?: Id[]; isExtra?: (placeId: Id) => boolean } = {},
): Plan | null {
  const { team } = now;

  if (held.kind === "person") {
    const { staffId, from } = held;
    const name = nameOf(team, staffId);
    const off = (place: Place, where: Plan["where"]): Plan => ({
      where,
      changes: [takeOff(place, !isExtra(place.id))],
      words: `Take ${name} off`,
      done: `${name} is off ${shiftWords(team, place)}.`,
      warnings: [],
    });
    if (spot.on === "team") return from ? off(from, "team") : null;
    const leave = from && !copy ? [takeOff(from, !isExtra(from.id))] : [];
    // Somebody is needed then already, so this is who it is.
    const gap =
      spot.on === "time" &&
      emptyFor(now, staffId, ({ day, from, to }) => day === spot.day && from <= spot.at && spot.at < to);
    if (gap) return planFor(now, held, { on: "shift", placeId: gap.id }, { copy, isExtra });
    if (spot.on === "time")
      return planNew(now, slotAt(now, spot.day, spot.at), { staffId, skillIds: skillIds ?? from?.skillIds, leave });
    const places = shiftWith(now, spot.placeId);
    const already = places.find((place) => place.staffId === staffId);
    if (already) return tapping ? off(already, spot.placeId) : null;
    if (!places.length) return null;
    const words = shiftWords(team, places[0]);
    return judged(now, {
      where: spot.placeId,
      changes: [...leave, putOn(places, staffId)],
      words,
      done: `${name} is on ${words}.`,
    });
  }

  if (held.kind === "draw") {
    if (spot.on !== "time") return null;
    const [start, end] = [held.at, spot.at].map((at) => round(at, NEW_STEP)).sort((a, b) => a - b);
    if (start === end) return null;
    const slot = onItsDay({ day: held.day, from: start, to: Math.min(end, start + DAY - STEP) });
    const { staffId } = held;
    const gap =
      staffId &&
      emptyFor(now, staffId, ({ day, from, to }) => day === slot.day && from === slot.from && to === slot.to);
    if (gap) return planFor(now, { kind: "person", staffId }, { on: "shift", placeId: gap.id });
    return planNew(now, slot, { staffId, skillIds });
  }

  const { places } = held;
  const [first] = places;
  if (spot.on === "team" && held.kind === "shift")
    return {
      where: "team",
      changes: removeAll(places),
      words: "Take this shift off the rota",
      done: `${shiftWords(team, first)} is off the rota.`,
      warnings: [],
    };
  if (spot.on !== "time") return null;

  let { day, from, to } = first;
  if (held.kind === "shift") {
    day = spot.day;
    from = within(0, round(spot.at - held.grip, STEP), DAY - STEP);
    to = from + first.to - first.from;
  } else {
    const end = round(spot.at - (held.grip ?? 0), STEP);
    if (held.end === "from") from = within(Math.max(0, to - DAY + STEP), end, Math.min(to, DAY) - STEP);
    else to = within(from + STEP, end, from + DAY - STEP);
  }
  const slot = { day, from, to };
  const after = { ...first, ...slot };
  if (sameTimes(first, after)) return null;
  const copying = copy && held.kind === "shift";
  const times = hoursWords(from, to);
  return judged(now, {
    where: slot,
    changes: copying
      ? copyShift(now, places, slot)
      : places.map((before) => ({ before, after: { ...before, ...slot } })),
    words:
      held.kind === "end"
        ? `${times}, ${hourCount(to - from)}`
        : `${copying ? "Copy to " : ""}${dayNames[day]}, ${times}`,
    done: `${copying ? "Copied" : "Changed"} to ${shiftWords(team, after)}.`,
  });
}
