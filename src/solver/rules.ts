import type { Blocker, Id, Range, RuleCode, Shift, SolveInput, Staff } from "./types";

const MINUTE = 60_000;

export const overlaps = (a: Range, b: Range) => a.start < b.end && b.start < a.end;
export const contains = (outer: Range, inner: Range) =>
  outer.start <= inner.start && inner.end <= outer.end;
export const minutes = ({ start, end }: Range) => (end - start) / MINUTE;
export const hasStarted = (shift: Range, now: number) => shift.start <= now;
export const isVolunteer = (staff: Staff, shift: Range) =>
  staff.volunteerWindows.some((window) => contains(window, shift));

/** Minutes between two shifts that don't overlap. */
export const gapBetween = (a: Range, b: Range) =>
  Math.max(a.start - b.end, b.start - a.end) / MINUTE;

/** Whether one person can hold both shifts. */
export function pairRule(a: Range, b: Range, minRestMinutes: number): RuleCode | undefined {
  if (overlaps(a, b)) return "OVERLAP";
  if (gapBetween(a, b) < minRestMinutes) return "REST";
}

/** Reasons someone can't take a shift that no swap could fix. */
export function fixedRules(staff: Staff, shift: Shift, input: SolveInput): RuleCode[] {
  const found: RuleCode[] = [];
  if (hasStarted(shift, input.now)) found.push("ALREADY_STARTED");
  if (input.excludedStaffIds.includes(staff.id)) found.push("EXCLUDED");
  if (input.absences.some((a) => a.staffId === staff.id && overlaps(a.range, shift)))
    found.push("ABSENT");
  if (!staff.skillIds.includes(shift.skillId)) found.push("MISSING_SKILL");
  if (staff.unavailable.some((range) => overlaps(range, shift))) found.push("UNAVAILABLE");
  return found;
}

/** Every rule broken if `staff`, already working `others`, also takes `shift`. */
export function gainRules(
  staff: Staff,
  shift: Shift,
  others: Shift[],
  input: SolveInput,
): RuleCode[] {
  const found = fixedRules(staff, shift, input);
  const clashes = others.map((other) => pairRule(shift, other, input.minRestMinutes));
  if (clashes.includes("OVERLAP")) found.push("OVERLAP");
  if (clashes.includes("REST")) found.push("REST");
  if (weekMinutes([shift, ...others], shift.weekKey) > staff.maxWeekMinutes)
    found.push("MAX_HOURS");
  return found;
}

export const weekMinutes = (shifts: Shift[], weekKey: string) =>
  shifts.reduce((sum, shift) => sum + (shift.weekKey === weekKey ? minutes(shift) : 0), 0);

/** Shifts left empty by the absences, and whose they were. Finished shifts are history. */
export function openings({ shifts, assignments, absences, now }: SolveInput) {
  const byId = new Map(shifts.map((shift) => [shift.id, shift]));
  const opened = assignments.filter(({ shiftId, staffId }) => {
    const shift = byId.get(shiftId);
    return (
      shift &&
      shift.end > now &&
      absences.some((a) => a.staffId === staffId && overlaps(a.range, shift))
    );
  });
  return {
    shiftIds: opened.map(({ shiftId }) => shiftId),
    staffIds: [...new Set(opened.map(({ staffId }) => staffId))] as Id[],
  };
}

/** Rules the rota breaks already. They are shown, but never stop a repair. */
export function rotaWarnings(input: SolveInput): Blocker[] {
  const byId = new Map(input.shifts.map((shift) => [shift.id, shift]));
  return input.staff.flatMap((staff) => {
    const own = input.assignments
      .filter(({ staffId }) => staffId === staff.id)
      .flatMap(({ shiftId }) => byId.get(shiftId) ?? []);
    return own.flatMap((shift) =>
      gainRules(staff, shift, own.filter((other) => other !== shift), input)
        .filter((rule) => rule !== "ALREADY_STARTED" && rule !== "ABSENT" && rule !== "EXCLUDED")
        .map((rule) => ({ staffId: staff.id, shiftId: shift.id, rule })),
    );
  });
}
