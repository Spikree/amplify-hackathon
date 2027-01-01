import { openings } from "./rules";
import type { Blocker, Id, Range, Repair, SolveInput, SolveResult } from "./types";

/** One local day, worked out by the caller so clock changes are handled in one place. */
export type StressDay = Range & { key: string };
/** One person out for one local day. */
export type StressCase = { staffId: Id; dayKey: string; absence: Range };
export type StressRating = "safe" | "fragile" | "breaks" | "unknown";
export type StressResult = {
  case: StressCase;
  rating: StressRating;
  repair: Repair;
  /** Why nobody can take a shift that stays empty. */
  blockers: Blocker[];
};

export type Training = { staffId: Id; skillId: Id };
export type TrainingSuggestion = Training & {
  /** Fragile or breaks, now safe. */
  weakSpotsRemoved: number;
  /** Breaks, now safe or fragile. */
  breaksRemoved: number;
  /** Re-tests that hit the time limit. */
  unknown: number;
};

/** The rota as it stands, before the week starts and with no repair under way. */
export function stressBase(input: SolveInput): SolveInput {
  const base: SolveInput = {
    ...input,
    now: Math.min(...input.shifts.map(({ start }) => start)) - 1,
    wantedShiftIds: [],
    excludedStaffIds: [],
    lastResortIds: [],
    lockedChanges: [],
  };
  // Shifts that are empty already aren't caused by a test, so no test should count them.
  const empty = new Set(openings(base).shiftIds);
  return { ...base, assignments: base.assignments.filter(({ shiftId }) => !empty.has(shiftId)) };
}

/** One case for each person on each day one of their shifts starts. */
export function stressCases(input: SolveInput, days: StressDay[]): StressCase[] {
  const byId = new Map(input.shifts.map((shift) => [shift.id, shift]));
  return days.flatMap((day) =>
    input.staff.flatMap(({ id: staffId }): StressCase[] => {
      const own = input.assignments
        .filter((assignment) => assignment.staffId === staffId)
        .flatMap(({ shiftId }) => byId.get(shiftId) ?? []);
      const today = own.filter(({ start }) => day.start <= start && start < day.end);
      if (today.length === 0) return [];
      // A night shift belongs to the day it starts, so last night's isn't part of today.
      const lastNight = own.filter(({ start, end }) => start < day.start && end > day.start);
      const absence = {
        start: Math.max(day.start, ...lastNight.map(({ end }) => end)),
        end: Math.max(day.end, ...today.map(({ end }) => end)),
      };
      return [{ staffId, dayKey: day.key, absence }];
    }),
  );
}

export const caseInput = (base: SolveInput, { staffId, absence }: StressCase): SolveInput => ({
  ...base,
  absences: [...base.absences, { staffId, range: absence }],
});

export function rate({ provenBest, best }: SolveResult): StressRating {
  if (!provenBest) return "unknown";
  if (best.uncoveredShiftIds.length > 0) return "breaks";
  return best.score.peopleChanged > 1 ? "fragile" : "safe";
}

export const isWeak = ({ rating }: { rating: StressRating }) =>
  rating === "fragile" || rating === "breaks";

/** Every skill each person doesn't have yet, one at a time. */
export function trainings({ staff, shifts }: SolveInput): Training[] {
  const skillIds = [
    ...new Set([...shifts.flatMap(({ skillIds }) => skillIds), ...staff.flatMap((p) => p.skillIds)]),
  ].sort();
  return staff
    .map(({ id, skillIds: known }) => ({ id, known }))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .flatMap(({ id, known }) =>
      skillIds
        .filter((skillId) => !known.includes(skillId))
        .map((skillId) => ({ staffId: id, skillId })),
    );
}

export const withTraining = (base: SolveInput, { staffId, skillId }: Training): SolveInput => ({
  ...base,
  staff: base.staff.map((person) =>
    person.id === staffId ? { ...person, skillIds: [...person.skillIds, skillId] } : person,
  ),
});

/**
 * Ranks training by what it fixes. `after[i][j]` is weak spot `j` tested again with `options[i]`.
 * Only weak spots need testing again: a new skill adds choices, so a safe case stays safe.
 */
export function rankTraining(
  weak: { rating: StressRating }[],
  options: Training[],
  after: StressRating[][],
): TrainingSuggestion[] {
  return options
    .map((option, i) => ({
      ...option,
      weakSpotsRemoved: after[i].filter((rating) => rating === "safe").length,
      breaksRemoved: after[i].filter(
        (rating, j) => weak[j].rating === "breaks" && (rating === "safe" || rating === "fragile"),
      ).length,
      unknown: after[i].filter((rating) => rating === "unknown").length,
    }))
    .filter(({ weakSpotsRemoved, breaksRemoved }) => weakSpotsRemoved + breaksRemoved > 0)
    .sort(
      (a, b) =>
        b.weakSpotsRemoved - a.weakSpotsRemoved ||
        b.breaksRemoved - a.breaksRemoved ||
        (a.staffId < b.staffId ? -1 : a.staffId > b.staffId ? 1 : a.skillId < b.skillId ? -1 : 1),
    );
}
