import type { Blocker, Change, Id, Range, RuleCode, Shift, SolveInput, Staff } from "./types";

const MINUTE = 60_000;

export const overlaps = (a: Range, b: Range) => a.start < b.end && b.start < a.end;
export const contains = (outer: Range, inner: Range) =>
  outer.start <= inner.start && inner.end <= outer.end;
export const minutes = ({ start, end }: Range) => (end - start) / MINUTE;
export const hasStarted = (shift: Range, now: number) => shift.start <= now;
export const isVolunteer = (staff: Staff, shift: Range) =>
  staff.volunteerWindows.some((window) => contains(window, shift));

/** The skills someone would need to take a shift. Any one will do, unless nobody else brings it. */
export function missingSkills({ skillIds: known }: Pick<Staff, "skillIds">, { skillIds, mustHave = [] }: Pick<Shift, "skillIds" | "mustHave">) {
  const missing = mustHave.filter((skillId) => !known.includes(skillId));
  if (missing.length > 0) return missing;
  return skillIds.some((skillId) => known.includes(skillId)) ? [] : skillIds;
}

const agreedTo = ({ lockedChanges }: SolveInput, shiftId: Id) =>
  lockedChanges.filter((change) => change.shiftId === shiftId);
/** Whether it's too late to move a shift. A change agreed before it started can still be made. */
export const isFixed = (shift: Shift, input: SolveInput) =>
  hasStarted(shift, input.now) && agreedTo(input, shift.id).length === 0;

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
  if (input.lockedChanges.some(({ to, givesUp }) => to === staff.id && givesUp === shift.id))
    found.push("GIVEN_UP");
  // A yes still counts once the shift has started, or if they said no to a different one.
  if (!agreedTo(input, shift.id).some(({ to }) => to === staff.id)) {
    if (hasStarted(shift, input.now)) found.push("ALREADY_STARTED");
    if (input.excludedStaffIds.includes(staff.id)) found.push("EXCLUDED");
  }
  if (input.absences.some((a) => a.staffId === staff.id && overlaps(a.range, shift)))
    found.push("ABSENT");
  if (missingSkills(staff, shift).length > 0) found.push("MISSING_SKILL");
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

/** The rules someone can agree to go past. Nobody can be in two places, or do a job they don't know. */
const limits: RuleCode[] = ["REST", "MAX_HOURS"];
export const breaksOnlyLimits = (broken: RuleCode[]) => broken.every((rule) => limits.includes(rule));

/** Whether someone has agreed to this shift, and to going past their limits in this repair. */
export const isOverLimits = ({ lockedChanges }: SolveInput, { shiftId, to }: Pick<Change, "shiftId" | "to">) =>
  lockedChanges.some((change) => change.shiftId === shiftId && change.to === to) &&
  lockedChanges.some((change) => change.to === to && change.overLimits);

export const weekMinutes = (shifts: Shift[], weekKey: string) =>
  shifts.reduce((sum, shift) => sum + (shift.weekKey === weekKey ? minutes(shift) : 0), 0);

/**
 * Shifts that need someone: any left empty by the absences, and whose they were, with any empty
 * ones that are wanted too. Finished shifts are history, unless someone agreed to work them.
 */
export function openings(input: SolveInput) {
  const { shifts, assignments, absences, wantedShiftIds, now } = input;
  const byId = new Map(shifts.map((shift) => [shift.id, shift]));
  const isOver = (shift: Shift) => shift.end <= now && agreedTo(input, shift.id).length === 0;
  const opened = assignments.filter(({ shiftId, staffId }) => {
    const shift = byId.get(shiftId);
    return shift && !isOver(shift) && absences.some((a) => a.staffId === staffId && overlaps(a.range, shift));
  });
  const taken = new Set(assignments.map(({ shiftId }) => shiftId));
  const empty = wantedShiftIds.filter((id) => {
    const shift = byId.get(id);
    return shift && !isOver(shift) && !taken.has(id);
  });
  return {
    shiftIds: [...opened.map(({ shiftId }) => shiftId), ...empty],
    staffIds: [...new Set(opened.map(({ staffId }) => staffId))] as Id[],
  };
}

/** Every shift a repair has to deal with: the openings, and any that people have agreed to give up. */
export const toCover = (input: SolveInput): Id[] => [
  ...new Set([...openings(input).shiftIds, ...input.lockedChanges.flatMap(({ givesUp }) => givesUp ?? [])]),
];

/**
 * People who only get a shift when nobody else can take it. Whoever is out is one of them: they
 * might manage a shift at another time.
 */
export const lastResorts = (input: SolveInput) =>
  new Set([...input.lastResortIds, ...openings(input).staffIds]);

/** Rules about one repair, which say nothing about the rota. */
const aboutRepairs: RuleCode[] = ["ALREADY_STARTED", "ABSENT", "EXCLUDED", "GIVEN_UP"];

/** Rules the rota breaks already. They are shown, but never stop a repair. */
export function rotaWarnings(input: SolveInput): Blocker[] {
  const byId = new Map(input.shifts.map((shift) => [shift.id, shift]));
  return input.staff.flatMap((staff) => {
    const own = input.assignments
      .filter(({ staffId }) => staffId === staff.id)
      .flatMap(({ shiftId }) => byId.get(shiftId) ?? []);
    return own.flatMap((shift) =>
      gainRules(staff, shift, own.filter((other) => other !== shift), input)
        .filter((rule) => !aboutRepairs.includes(rule))
        .map((rule) => ({ staffId: staff.id, shiftId: shift.id, rule })),
    );
  });
}
