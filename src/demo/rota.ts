import type * as server from "@/lib/rota";
import { MOST_SHIFTS, Refusal, why } from "@/rota/checks";
import type { Change, Place } from "@/rota/edit";
import { addDays, DAY, dayAt, dayNames, instantAt, minutesInto, weekdayOf } from "@/rota/time";
import { inSkillOrder, type RotaShift } from "@/rota/week";
import { overlaps } from "@/solver/rules";
import type { Id } from "@/solver/types";
import { bumpWeeks, isBusy, personIn, timesAway, type Cafe } from "./cafe";
import { closeIfDone, forgetYeses } from "./repairs";

/**
 * Changing the demo's rota: what lib/rota.ts does, on the browser's copy. Each of these changes
 * `cafe`, or throws a Refusal.
 */

/** Used by: every change to a week. */
function openWeek(cafe: Cafe, now: number, week: string) {
  const today = dayAt(now, cafe.team.timezone);
  if (addDays(week, 7) <= today) throw new Refusal(why.weekOver);
  if (week > addDays(today, 366)) throw new Refusal(why.tooFarAhead);
  bumpWeeks(cafe, [week]);
}

// ---------- Shifts ----------

export function changeShifts(cafe: Cafe, now: number, { week, changes }: { week: string; changes: Change[] }) {
  const zone = cafe.team.timezone;
  const before = changes.flatMap(({ before }) => before ?? []);
  const after = changes.flatMap(({ after }) => after ?? []);
  if (after.some(({ from, to }) => to <= from || to >= from + DAY)) throw new Refusal(why.sameTimes);
  openWeek(cafe, now, week);

  const asShift = ({ id, skillIds, staffId, day, from, to }: Place): RotaShift => {
    const date = addDays(week, day);
    const [start, end] = [instantAt(date, from, zone), instantAt(date, to, zone)];
    return { id, week, skillIds: inSkillOrder(skillIds), staffId, start, end };
  };
  const words = ({ id, week, skillIds, staffId, start, end }: RotaShift) =>
    `${id} ${week} ${skillIds} ${staffId} ${start} ${end}`;
  const saved = new Map(cafe.shifts.map((shift) => [shift.id, words(shift)]));
  if (before.some((place) => saved.get(place.id) !== words(asShift(place)))) throw new Refusal(why.changedElsewhere);

  const canBe = changes.every(({ before, after }) => {
    if (!after) return true;
    // Someone who has left can stay on a shift, but can't be put on another.
    const isStaying = !after.staffId || after.staffId === before?.staffId || personIn(cafe, after.staffId);
    const isKnown = after.skillIds.every((id) => cafe.skills.some((skill) => skill.id === id));
    return isStaying && isKnown && (before || !saved.has(after.id));
  });
  if (!canBe) throw new Refusal(why.gone);
  const next = after.map(asShift);
  if (next.some(({ start, end }) => end <= start)) throw new Refusal(why.clocksChange);

  // Anyone who said yes about one of these while finding cover said yes to how it was before.
  forgetYeses(cafe, before.map(({ id }) => id));
  const touched = new Set([...before, ...after].map(({ id }) => id));
  cafe.shifts = [...cafe.shifts.filter(({ id }) => !touched.has(id)), ...next];
  forgetRemoved(cafe, changes.flatMap(({ before, after }) => (before && !after ? before.id : [])));

  const moving = new Set(after.map(({ staffId }) => staffId));
  const [twice] = cafe.shifts
    .filter((shift) => shift.staffId && moving.has(shift.staffId) && isBusy(cafe, shift.staffId, shift))
    .sort((a, b) => a.start - b.start);
  if (twice) {
    const name = cafe.staff.find(({ id }) => id === twice.staffId)!.name;
    throw new Refusal(why.busy(name, dayNames[weekdayOf(dayAt(twice.start, zone))]));
  }
  if (cafe.shifts.filter((shift) => shift.week === week).length > MOST_SHIFTS) throw new Refusal(why.tooManyShifts);
  closeIfDone(cafe, now);
}

/** Nobody can be needed for a shift that's gone. */
function forgetRemoved({ repairs }: Cafe, removed: Id[]) {
  for (const repair of repairs) {
    repair.wanted = repair.wanted.filter((id) => !removed.includes(id));
    repair.answers = repair.answers.filter(
      ({ shiftId, givesUp }) => !removed.includes(shiftId) && !(givesUp && removed.includes(givesUp)),
    );
  }
}

/** Anyone who has left, is away, or would be in two places at once is left off. */
export function copyLastWeek(cafe: Cafe, now: number, week: string) {
  const zone = cafe.team.timezone;
  openWeek(cafe, now, week);
  if (cafe.shifts.some((shift) => shift.week === week)) throw new Refusal(why.alreadyPlanned);
  /** The same clock time, a week later. */
  const later = (time: number) => {
    const day = dayAt(time, zone);
    return instantAt(addDays(day, 7), minutesInto(day, time, zone), zone);
  };
  const copies = cafe.shifts.flatMap((shift): RotaShift | [] => {
    if (shift.week !== addDays(week, -7)) return [];
    const times = { start: later(shift.start), end: later(shift.end) };
    const person = personIn(cafe, shift.staffId);
    const isFree =
      person && !isBusy(cafe, person.id, times) && !timesAway(cafe, person.id).some((range) => overlaps(range, times));
    return { ...shift, ...times, id: crypto.randomUUID(), week, staffId: isFree ? person.id : null };
  });
  if (!copies.length) throw new Refusal(why.nothingToCopy);
  cafe.shifts.push(...copies);
  return { shifts: copies.length, empty: copies.filter(({ staffId }) => !staffId).length };
}

// ---------- Opening hours and time away ----------

export function saveOpeningHours(cafe: Cafe, _now: number, input: server.OpeningHoursInput) {
  cafe.hours = input.flatMap((day, index) => (day ? { weekday: index + 1, ...day } : []));
}

export function addTimeAway(cafe: Cafe, now: number, { staffId, from, to }: server.TimeAwayInput) {
  const zone = cafe.team.timezone;
  if (![from, to].every((day) => /^\d{4}-\d\d-\d\d$/.test(day))) throw new Refusal(why.noDate);
  if (from > to) throw new Refusal(why.daysBackwards);
  if (to > addDays(from, 366)) throw new Refusal(why.tooLong);
  if (to < dayAt(now, zone)) throw new Refusal(why.daysOver);
  if (!personIn(cafe, staffId)) throw new Refusal(why.gone);
  const range = { start: instantAt(from, 0, zone), end: instantAt(addDays(to, 1), 0, zone) };
  cafe.away.push({ id: crypto.randomUUID(), staffId, ...range });
  return { shifts: cafe.shifts.filter((shift) => shift.staffId === staffId && overlaps(shift, range)).length };
}

export function removeTimeAway(cafe: Cafe, _now: number, windowId: Id) {
  const others = cafe.away.filter(({ id }) => id !== windowId);
  if (others.length === cafe.away.length) throw new Refusal(why.gone);
  cafe.away = others;
}
