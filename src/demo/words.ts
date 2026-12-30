import type { Blocker, Change, Id, Range, Reason, Repair, RuleCode, Shift } from "@/solver/types";
import { dayOf, days, skills } from "./data";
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

/** The changes in the order they make sense: the cover first, then whoever covers the cover. */
export function inOrder({ changes }: Repair): Change[] {
  const gainers = new Set(changes.map(({ to }) => to));
  const ordered = changes.filter(({ from }) => !from || !gainers.has(from));
  for (let i = 0; i < ordered.length; i++)
    ordered.push(...changes.filter((c) => c.from === ordered[i].to && !ordered.includes(c)));
  return [...ordered, ...changes.filter((c) => !ordered.includes(c))];
}

/** One plain sentence for each change, such as "Jo opens up instead of Sam." */
export function story(repair: Repair) {
  const steps = inOrder(repair);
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
export const list = (items: string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const inHours = (minutes: number) => Number((minutes / 60).toFixed(1));

/** What to ask one person to do. */
export const askFor = (changes: Change[], all: Change[], staffId: Id) => [
  ...changes.map(({ shiftId }) => `Work ${shiftName(shiftId)}.`),
  ...all
    .filter(({ from }) => from === staffId)
    .map(({ shiftId, to }) => `${nameOf(to)} takes their ${shiftName(shiftId)}.`),
];

/** Why this person was picked, in words taken straight from the solver's facts. */
export function whyThem(reasons: Reason[], staffId: Id): string {
  const own = reasons.filter((reason) => reason.staffId === staffId);
  const has = (code: Reason["code"]) => own.find((reason) => reason.code === code)?.values;
  const rest = own
    .filter(({ code }) => code === "REST")
    .map(({ values }) => Number(values.minutes));
  const hours = has("HOURS");
  const trained = [
    ...new Set(
      own
        .filter(({ code }) => code === "SKILL")
        .map(({ values }) => skills[values.skillId].toLowerCase()),
    ),
  ];
  return [
    `${list(trained.map((skill) => (skill === "keys" ? "has keys" : `knows the ${skill}`))).replace(/^./, (c) => c.toUpperCase())}.`,
    has("VOLUNTEERED") && "Up for extra shifts.",
    !has("SWAP") && "Free then.",
    rest.length > 0 && `At least ${inHours(Math.min(...rest))} hours’ rest either side.`,
    hours && `${inHours(Number(hours.minutes))} of ${inHours(Number(hours.max))} hours this week.`,
  ]
    .filter(Boolean)
    .join(" ");
}

const blocked: Record<RuleCode, (skill: string) => string> = {
  ABSENT: () => "Out",
  EXCLUDED: () => "Said no, or didn’t answer",
  MISSING_SKILL: (skill) => (skill === "keys" ? "No keys" : `Doesn’t know the ${skill}`),
  UNAVAILABLE: () => "Away then",
  OVERLAP: () => "Already working then",
  REST: () => "Would get less than 11 hours’ rest",
  MAX_HOURS: () => "Would go over their hours",
  ALREADY_STARTED: () => "The shift has already started",
};

/** Why nobody can take a shift, with people grouped by what's in the way. */
export function whyNobody(blockers: Blocker[], shiftId: Id) {
  const own = blockers.filter((blocker) => blocker.shiftId === shiftId);
  const skill = skills[shiftById(shiftId).skillId].toLowerCase();
  if (own.some(({ rule }) => rule === "ALREADY_STARTED"))
    return [{ why: blocked.ALREADY_STARTED(skill), who: "" }];
  return (Object.keys(blocked) as RuleCode[]).flatMap((rule) => {
    const people = own.filter((blocker) => blocker.rule === rule);
    return people.length > 0
      ? { why: blocked[rule](skill), who: list(people.map(({ staffId }) => nameOf(staffId))) }
      : [];
  });
}

export function duration(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return seconds < 60
    ? count(seconds, "second")
    : `${count(Math.floor(seconds / 60), "minute")} ${count(seconds % 60, "second")}`;
}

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
