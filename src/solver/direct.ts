import { breaksOnlyLimits, gainRules, gapBetween, isVolunteer, lastResorts, minutes, toCover, weekMinutes } from "./rules";
import { solve } from "./solve";
import type { Change, Id, Repair, Shift, SolveInput } from "./types";

/** How many to offer. */
const MOST = 3;
const DAY = 24 * 60;

/**
 * Ways to cover without changing anyone else's shifts, for when the best repair needs several people
 * to move or can't cover everything. Someone may have to go over their weekly hours or have less
 * rest, so the manager chooses. Every other rule still counts. `known` is what's been found, best first.
 */
export function findDirect(input: SolveInput, known: Repair[], elapsedMs: () => number, most = MOST): Repair[] {
  const open = toCover(input);
  const [best] = known;
  if (!best.uncoveredShiftIds.length && best.changes.every(({ shiftId }) => open.includes(shiftId))) return [];

  const startOf = new Map(input.shifts.map(({ id, start }) => [id, start]));
  const soonest = (ids: Id[]) => ids.toSorted((a, b) => startOf.get(a)! - startOf.get(b)! || (a < b ? -1 : 1));
  const outOfTime = () => elapsedMs() > input.timeLimitMs;
  /** Shares out what it can with nobody giving anything up. */
  const attempt = (lockedChanges: Change[]) => {
    const begun = elapsedMs();
    const limits = { maxChainLength: 1, timeLimitMs: input.timeLimitMs / 50 };
    const { best, lockedConflict } = solve({ ...input, ...limits, lockedChanges }, () => elapsedMs() - begun);
    return lockedConflict ? undefined : best;
  };
  /** Then finds someone for each shift that's left, soonest first. */
  function finish(lockedChanges: Change[], tried: Id[] = []): Repair | undefined {
    const repair = attempt(lockedChanges);
    const next = repair && soonest(repair.uncoveredShiftIds).find((id) => !tried.includes(id));
    if (!next || outOfTime()) return repair;
    for (const change of bestFits(next, { ...input, lockedChanges })) {
      const finished = finish([...lockedChanges, change], [...tried, next]);
      if (finished) return finished;
    }
    return finish(lockedChanges, [...tried, next]);
  }

  const start = attempt(input.lockedChanges);
  if (!start) return [];
  // The choice is about the first shift that nobody is free for.
  const first = soonest(start.uncoveredShiftIds).find((id) => bestFits(id, input).length);
  const found = new Map<string, Repair>();
  const isNew = (repair: Repair) => !known.some((other) => keyOf(other) === keyOf(repair));
  for (const change of first ? bestFits(first, input) : [undefined]) {
    if (found.size >= most || outOfTime()) break;
    const repair = change ? finish([...input.lockedChanges, change]) : start;
    if (repair && repair.uncoveredShiftIds.length <= best.uncoveredShiftIds.length && isNew(repair))
      found.set(keyOf(repair), repair);
  }
  return [...found.values()];
}

const keyOf = ({ changes, uncoveredShiftIds }: Repair) =>
  [...changes.map(({ shiftId, to }) => `${shiftId}>${to}`), ...uncoveredShiftIds].join();

/** Everyone who could take a shift and keep their own, starting with whoever it suits best. */
function bestFits(shiftId: Id, input: SolveInput): Change[] {
  const shift = input.shifts.find(({ id }) => id === shiftId)!;
  const from = input.assignments.find((assignment) => assignment.shiftId === shiftId)?.staffId ?? null;
  const resorts = lastResorts(input);
  const held = new Map(input.assignments.map(({ shiftId, staffId }) => [shiftId, staffId]));
  for (const id of toCover(input)) held.delete(id);
  for (const { shiftId, to } of input.lockedChanges) held.set(shiftId, to);
  return input.staff
    .flatMap((person) => {
      const others = input.shifts.filter(({ id }) => id !== shiftId && held.get(id) === person.id);
      const broken = gainRules(person, shift, others, input);
      if (!breaksOnlyLimits(broken)) return [];
      const over = Math.max(0, weekMinutes([shift, ...others], shift.weekKey) - person.maxWeekMinutes);
      const rank = [
        resorts.has(person.id) ? 1 : 0,
        hasShortNight(shift, others, input) ? 1 : 0,
        over,
        isVolunteer(person, shift) ? 0 : 1,
        person.recentCovers,
      ];
      const change: Change = { shiftId, from, to: person.id, overLimits: broken.length > 0 || undefined };
      return [{ person, rank, change }];
    })
    .sort((a, b) => {
      const at = a.rank.findIndex((part, i) => part !== b.rank[i]);
      return at >= 0 ? a.rank[at] - b.rank[at] : a.person.id < b.person.id ? -1 : 1;
    })
    .map(({ change }) => change);
}

/** A longer day is easier than coming back too soon after one. It's a longer day if there's still time to rest. */
function hasShortNight(shift: Shift, others: Shift[], { minRestMinutes }: Pick<SolveInput, "minRestMinutes">) {
  const near = [shift, ...others.filter((other) => gapBetween(shift, other) < minRestMinutes)];
  const day = { start: Math.min(...near.map(({ start }) => start)), end: Math.max(...near.map(({ end }) => end)) };
  return near.length > 1 && minutes(day) > DAY - minRestMinutes;
}
