import { breaksOnlyLimits, gainRules, isOverLimits, isVolunteer, lastResorts, minutes, pairRule, toCover } from "./rules";
import type { Id, Score, Shift, SolveInput } from "./types";

/**
 * Tries every possible final rota. Slow on purpose, and only used in tests, to
 * check that solve() finds the best repair. Shares the rules, not the search.
 */
export function bruteForce(input: SolveInput): { score: Score; key: string } | undefined {
  const { shifts, staff, maxChainLength, lockedChanges } = input;
  const before = new Map<Id, Id | null>(shifts.map(({ id }) => [id, null]));
  for (const { shiftId, staffId } of input.assignments) before.set(shiftId, staffId);
  const opened = toCover(input);
  const resorts = lastResorts(input);
  const movable = shifts.filter(
    ({ id, start }) => opened.includes(id) || (before.get(id) && start > input.now),
  );
  const after = new Map(before);
  let best: { score: Score; key: string } | undefined;

  function judge() {
    const gains = movable.filter(({ id }) => after.get(id) && after.get(id) !== before.get(id));
    const lost = movable.filter(
      ({ id }) => !opened.includes(id) && after.get(id) !== before.get(id),
    );
    if (!lockedChanges.every(({ shiftId, to }) => after.get(shiftId) === to)) return;
    if (!chainsHold(gains, lost)) return;
    for (const shift of gains) {
      const person = staff.find(({ id }) => id === after.get(shift.id))!;
      const others = shifts.filter((s) => s !== shift && after.get(s.id) === person.id);
      const broken = gainRules(person, shift, others, input);
      if (broken.length > 0 && !(isOverLimits(input, { shiftId: shift.id, to: person.id }) && breaksOnlyLimits(broken)))
        return;
    }
    const people = staff.filter(({ id }) => gains.some((shift) => after.get(shift.id) === id));
    const score: Score = {
      uncovered: movable.filter(({ id }) => !after.get(id)).length,
      lastResorts: gains.filter(({ id }) => resorts.has(after.get(id)!)).length,
      peopleChanged: people.length,
      nonVolunteers: people.filter((p) =>
        gains.some((shift) => after.get(shift.id) === p.id && !isVolunteer(p, shift)),
      ).length,
      recentCovers: people.reduce((sum, p) => sum + p.recentCovers, 0),
      minutesMoved: gains.reduce((sum, shift) => sum + minutes(shift), 0),
    };
    const key = gains
      .map((shift) => `${shift.id}>${after.get(shift.id)}`)
      .sort()
      .join();
    if (!best || compare({ score, key }, best) < 0) best = { score, key };
  }

  /** Every lost shift must be given up for a different gained one, in chains that end at an opening. */
  function chainsHold(gains: Shift[], lost: Shift[]) {
    const depth = new Map<Id, number>(opened.map((id) => [id, 1]));
    // Whoever said what they'd give up for a shift, or that they'd go past a limit, gives up nothing more for it.
    const used = new Set<Id>(
      lockedChanges.flatMap((change) => (change.givesUp || isOverLimits(input, change) ? change.shiftId : [])),
    );
    function match(remaining: Shift[]): boolean {
      if (remaining.length === 0) return true;
      return remaining.some((shift) =>
        gains.some((gain) => {
          const step = depth.get(gain.id);
          if (!step || step >= maxChainLength || used.has(gain.id)) return false;
          if (after.get(gain.id) !== before.get(shift.id)) return false;
          if (gain.weekKey !== shift.weekKey && !pairRule(gain, shift, input.minRestMinutes))
            return false;
          used.add(gain.id);
          depth.set(shift.id, step + 1);
          const works = match(remaining.filter((other) => other !== shift));
          used.delete(gain.id);
          depth.delete(shift.id);
          return works;
        }),
      );
    }
    return match(lost);
  }

  function assign(index: number) {
    if (index === movable.length) return judge();
    for (const owner of [null, ...staff.map(({ id }) => id)]) {
      // Whoever is out, or has given it up, can't stay on it.
      if (owner && owner === before.get(movable[index].id) && opened.includes(movable[index].id))
        continue;
      after.set(movable[index].id, owner);
      assign(index + 1);
    }
  }
  assign(0);
  return best;
}

function compare(a: { score: Score; key: string }, b: { score: Score; key: string }) {
  for (const part of [
    "uncovered",
    "lastResorts",
    "peopleChanged",
    "nonVolunteers",
    "recentCovers",
    "minutesMoved",
  ] as const)
    if (a.score[part] !== b.score[part]) return a.score[part] - b.score[part];
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}
