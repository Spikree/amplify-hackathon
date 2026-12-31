import { count, duration, inOrder, type Voice } from "@/repair/words";
import { list } from "@/rota/week";
import type { Id, Range, Repair, Shift } from "@/solver/types";
import { dayOf, days, MIN_REST_MINUTES, skills } from "./data";
import type { StressResult } from "@/solver/stress";
import { overlaps } from "@/solver/rules";
import { personById, shiftById, type LogEntry, type Session } from "./session";

export const clock = (time: number) => new Date(time).toISOString().slice(11, 16);
/** 7am, 2pm or 8:30am: quicker to read than 07:00. */
const plainTime = (time: number) => {
  const [hour, minute] = clock(time).split(":").map(Number);
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""}${hour < 12 ? "am" : "pm"}`;
};
export const hoursOf = ({ start, end }: Range) => `${plainTime(start)} to ${plainTime(end)}`;

const opensUp = (shift: Shift) => Number(clock(shift.start).slice(0, 2)) < 12;
/** What a shift is for. Whoever opens or closes needs keys. */
export const jobOf = (shift: Shift) =>
  shift.skillId === "keys" ? (opensUp(shift) ? "Opening" : "Closing") : skills[shift.skillId];
const doing = (shift: Shift) =>
  shift.skillId === "keys"
    ? opensUp(shift)
      ? "opens up"
      : "closes up"
    : shift.skillId === "till"
      ? "works the till"
      : "works in the kitchen";

export const startOf = (shiftId: Id) => shiftById(shiftId).start;

/** One plain sentence for each change, such as "Jo opens up instead of Sam." */
export function story(repair: Repair) {
  const steps = inOrder(repair, startOf);
  const manyDays = new Set(steps.map(({ shiftId }) => dayOf(shiftById(shiftId).start))).size > 1;
  return steps.map(({ shiftId, from, to }) => {
    const shift = shiftById(shiftId);
    return {
      shiftId,
      text: `${nameOf(to)} ${doing(shift)}${manyDays ? ` on ${days[dayOf(shift.start)]}` : ""}${
        from ? ` instead of ${nameOf(from)}` : ""
      }.`,
    };
  });
}
export const shiftName = (id: Id) => {
  const shift = shiftById(id);
  return `${days[dayOf(shift.start)]} ${jobOf(shift).toLowerCase()}, ${hoursOf(shift)}`;
};
const nameOf = (id: Id) => personById(id).name;

/** How the cafe talks: whoever opens or closes "has keys", and the rest "knows the till". */
export const voice: Voice = {
  nameOf,
  shiftName,
  shiftNames: (shiftIds) => shiftIds.map(shiftName),
  has: (skillIds) => list(skillIds.map((id) => (id === "keys" ? "has keys" : `knows the ${id}`))),
  lacks: (shiftId) => {
    const { skillId } = shiftById(shiftId);
    return skillId === "keys" ? "No keys" : `Doesn’t know the ${skillId}`;
  },
  minRestMinutes: MIN_REST_MINUTES,
};

export function logLine(entry: LogEntry): string {
  switch (entry.kind) {
    case "out":
      return `${nameOf(entry.staffId)} is out`;
    case "yes":
      return `${nameOf(entry.staffId)} said yes`;
    case "no":
      return `${nameOf(entry.staffId)} said no`;
    case "no_answer":
      return `${nameOf(entry.staffId)} didn’t answer`;
    case "volunteer_on":
      return `${nameOf(entry.staffId)} is up for extra on ${days[entry.day]}`;
    case "volunteer_off":
      return `${nameOf(entry.staffId)} is no longer up for extra on ${days[entry.day]}`;
    case "promises_dropped":
      return "Started again without the earlier yeses";
    case "applied":
      return entry.uncovered > 0
        ? `Rota changed, with ${count(entry.uncovered, "shift")} still open`
        : `Rota changed. Time to cover: ${duration(entry.took)}`;
  }
}

/** Names the gap in the rota, never the person who might be out. */
export function gapTitle({ assignments }: Session, { case: test, repair, rating }: StressResult) {
  const empty = repair.uncoveredShiftIds;
  const opened = assignments
    .filter(
      ({ shiftId, staffId }) =>
        staffId === test.staffId && overlaps(test.absence, shiftById(shiftId)),
    )
    .map(({ shiftId }) => shiftId);
  const named = (ids: Id[]) =>
    list(
      ids.map((id) => {
        const shift = shiftById(id);
        return `${days[dayOf(shift.start)]} ${jobOf(shift).toLowerCase()}`;
      }),
    );
  if (rating === "unknown") return `${named(opened)} couldn’t be checked in time`;
  if (empty.length > 0)
    return empty.every((id) => shiftById(id).skillId === "keys")
      ? `${named(empty)} ${empty.length > 1 ? "have" : "has"} no backup with keys`
      : `${named(empty)} ${empty.length > 1 ? "have" : "has"} no backup`;
  return `${named(opened)} ${opened.length > 1 ? "take" : "takes"} ${count(repair.score.peopleChanged, "call")} to cover`;
}

export const skillGained = (name: string, skillId: Id) =>
  skillId === "keys" ? `If ${name} had keys` : `If ${name} knew the ${skills[skillId].toLowerCase()}`;
