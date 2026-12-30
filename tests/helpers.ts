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
  skillId: "till",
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
  excludedStaffIds: [],
  lockedChanges: [],
  maxChainLength: 3,
  timeLimitMs: 1000,
  ...over,
});

export const noClock = () => 0;

/** A small repeatable random number generator, so a failure can be run again. */
function random(seed: number) {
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
    return shift(`s${i}`, start, start + 4 + 2 * pick(3), { skillId: next() < (i ? 0.7 : 0.2) ? "till" : "keys" });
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
  });
}
