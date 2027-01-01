import { gainRules } from "@/solver/rules";
import type { Shift, SolveInput, Staff } from "@/solver/types";

export const HOUR = 3_600_000;
/** Hours after Monday 4 January 2027, 00:00 UTC. */
export const at = (hour: number) => Date.UTC(2027, 0, 4) + hour * HOUR;
export const range = (start: number, end: number) => ({ start: at(start), end: at(end) });

export const person = (id: string, over: Partial<Staff> = {}): Staff => ({
  id,
  name: id,
  skillIds: ["till"],
  maxWeekMinutes: 40 * 60,
  recentCovers: 0,
  unavailable: [],
  volunteerWindows: [],
  ...over,
});

export const shift = (id: string, start: number, end: number, over: Partial<Shift> = {}): Shift => ({
  id,
  ...range(start, end),
  skillIds: ["till"],
  weekKey: "2027-01-04",
  ...over,
});

export const input = (over: Partial<SolveInput>): SolveInput => ({
  now: at(0),
  minRestMinutes: 660,
  staff: [],
  shifts: [],
  assignments: [],
  absences: [],
  wantedShiftIds: [],
  excludedStaffIds: [],
  lastResortIds: [],
  lockedChanges: [],
  maxChainLength: 3,
  timeLimitMs: 1000,
  ...over,
});

export const noClock = () => 0;
/** Only moves on when the solver looks at it, so a slow computer gets the same answer as a fast one. */
export function stepClock() {
  let looks = 0;
  return () => looks++;
}

/**
 * A team of `size` who all know the till, with Sam on it from Monday to Friday. Everyone else
 * works four other days of eight hours. Half of them have no hours left, and the rest have room
 * for one more shift.
 */
export function bigRota(size: number): SolveInput {
  const others = Array.from({ length: size - 1 }, (_, i) =>
    person(`p${String(i).padStart(3, "0")}`, { maxWeekMinutes: (i % 2 ? 40 : 32) * 60 }),
  );
  const nineToFive = (day: number) => [24 * day + 9, 24 * day + 17] as const;
  const usual = [
    ...[0, 1, 2, 3, 4].map((day) => ({ day, who: "sam" })),
    ...others.flatMap(({ id }, i) => [0, 1, 2, 3].map((n) => ({ day: (i + n * 2) % 7, who: id }))),
  ].map(({ day, who }) => ({ who, shift: shift(`${who}-${day}`, ...nineToFive(day)) }));
  return input({
    staff: [person("sam"), ...others],
    shifts: usual.map(({ shift }) => shift),
    assignments: usual.map(({ who, shift }) => ({ shiftId: shift.id, staffId: who })),
    absences: [{ staffId: "sam", range: range(0, 168) }],
  });
}

/** A small repeatable random number generator, so a failure can be run again. */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomRota(seed: number): SolveInput {
  const next = random(seed);
  const pick = (n: number) => Math.floor(next() * n);
  const staff = Array.from({ length: 4 + pick(2) }, (_, i) =>
    person("abcde"[i], {
      skillIds: next() < 0.45 ? ["till", "keys"] : ["till"],
      maxWeekMinutes: [14, 20, 40, 40][pick(4)] * 60,
      recentCovers: pick(3),
      unavailable: next() < 0.2 ? [range(24 * pick(3), 24 * pick(3) + 24)].filter((r) => r.end > r.start) : [],
      volunteerWindows: next() < 0.4 ? [range(0, 24 * (1 + pick(3)))] : [],
    }),
  );
  const shifts = Array.from({ length: 5 }, (_, i) => {
    const start = 24 * pick(2) + [6, 9, 12, 20][pick(4)];
    return shift(`s${i}`, start, start + 4 + 2 * pick(3), { skillIds: [next() < (i ? 0.7 : 0.2) ? "till" : "keys"] });
  });
  const assignments = shifts.flatMap(({ id }, i) =>
    next() < 0.95 ? [{ shiftId: id, staffId: staff[i % staff.length].id }] : [],
  );
  const absences = staff
    .slice(0, next() < 0.75 ? 1 : 2)
    .map(({ id }) => ({ staffId: id, range: next() < 0.5 ? range(0, 72) : range(24 * pick(3), 72) }));
  return input({
    staff,
    shifts,
    assignments,
    absences,
    now: at([0, 0, 0, 10][pick(4)]),
    minRestMinutes: [0, 660, 660][pick(3)],
    excludedStaffIds: next() < 0.15 ? [staff[staff.length - 1].id] : [],
    lastResortIds: next() < 0.4 ? [staff[1 + pick(staff.length - 1)].id] : [],
  });
}

/** A lifelike week for a bigger team: early, day, late and short shifts, and four skills. */
export function randomTeam(seed: number, size: number): SolveInput {
  const next = random(seed);
  const pick = <T,>(items: T[]) => items[Math.floor(next() * items.length)];
  const skills = ["till", "keys", "bar", "floor"];
  const staff = Array.from({ length: size }, (_, i) =>
    person(`p${String(i).padStart(3, "0")}`, {
      skillIds: skills.filter((_, k) => k === i % skills.length || next() < 0.4),
      maxWeekMinutes: pick([20, 30, 40, 40]) * 60,
      recentCovers: Math.floor(next() * 3),
    }),
  );
  const rota = input({ staff, now: at(-24) });
  const held = new Map<string, Shift[]>(staff.map(({ id }) => [id, []]));
  for (let i = 0; i < size * 3.8; i++) {
    const [from, hours] = pick([[7, 8], [10, 8], [15, 8], [12, 5]]);
    const start = 24 * (i % 7) + from;
    const made = shift(`s${String(i).padStart(4, "0")}`, start, start + hours, { skillIds: [pick(skills)] });
    rota.shifts.push(made);
    const free = staff.filter((p) => !gainRules(p, made, held.get(p.id)!, rota).length);
    if (!free.length) continue;
    const who = pick(free).id;
    held.get(who)!.push(made);
    rota.assignments.push({ shiftId: made.id, staffId: who });
  }
  const busiest = [...held].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));
  return { ...rota, absences: busiest.slice(0, 2).map(([staffId]) => ({ staffId, range: range(0, 168) })) };
}
