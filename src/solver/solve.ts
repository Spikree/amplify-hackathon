import { explain } from "./reasons";
import {
  fixedRules,
  gainRules,
  hasStarted,
  isVolunteer,
  minutes,
  openings,
  pairRule,
} from "./rules";
import type { Blocker, Change, Id, Repair, Score, Shift, SolveInput, SolveResult } from "./types";

/** How many repairs to keep: the best one and two alternatives. */
const KEEP = 3;

type Found = { cost: number[]; key: string; changes: Change[]; uncovered: Id[] };

function compareCost(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
const compareFound = (a: Found, b: Found) =>
  compareCost(a.cost, b.cost) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/**
 * Finds the least disruptive repair, by depth-first search with branch and bound.
 * The timer is passed in, so the solver never reads a clock itself.
 */
export function solve(input: SolveInput, elapsedMs: () => number): SolveResult {
  const staff = [...input.staff].sort((a, b) => (a.id < b.id ? -1 : 1));
  const shifts = [...input.shifts].sort((a, b) => (a.id < b.id ? -1 : 1));
  const personAt = new Map(staff.map(({ id }, i) => [id, i]));
  const shiftAt = new Map(shifts.map(({ id }, i) => [id, i]));

  const original: (Id | null)[] = shifts.map(() => null);
  for (const { shiftId, staffId } of input.assignments) {
    const s = shiftAt.get(shiftId);
    if (s !== undefined) original[s] = staffId;
  }
  const opened = openings(input);
  const isOpening = new Set(opened.shiftIds);
  const owner = original.map((id, s) =>
    id === null || isOpening.has(shifts[s].id) ? -1 : (personAt.get(id) ?? -1),
  );
  const held: number[][] = staff.map((_, p) => shifts.flatMap((_, s) => (owner[s] === p ? s : [])));
  const locks = new Map(
    input.lockedChanges.map(({ shiftId, to }) => [shiftAt.get(shiftId) ?? -1, personAt.get(to) ?? -1]),
  );

  // Everything that never changes during the search is worked out once.
  const clashes = shifts.map((a) =>
    shifts.map((b) => pairRule(a, b, input.minRestMinutes) !== undefined),
  );
  const length = shifts.map(minutes);
  const started = shifts.map((shift) => hasStarted(shift, input.now));
  const volunteers = shifts.map((shift) => staff.map((person) => isVolunteer(person, shift)));
  const candidates = shifts.map((shift, s) =>
    staff
      .flatMap((person, p) =>
        !opened.staffIds.includes(person.id) && fixedRules(person, shift, input).length === 0
          ? p
          : [],
      )
      .sort(
        (a, b) =>
          Number(volunteers[s][b]) - Number(volunteers[s][a]) ||
          staff[a].recentCovers - staff[b].recentCovers ||
          a - b,
      ),
  );

  const open = opened.shiftIds.map((id) => shiftAt.get(id)!);
  const depth = shifts.map(() => 1);
  const givenUpBy = shifts.map(() => -1);
  const gained = shifts.map(() => false);
  const gains = staff.map(() => 0);
  const unasked = staff.map(() => 0);
  const uncovered: number[] = [];
  /** Uncovered, people, non-volunteers, recent covers, minutes: the ranking order in the spec. */
  const cost = [0, 0, 0, 0, 0];

  let best: Found | undefined;
  const kept: Found[] = [];
  let steps = 0;
  let outOfTime = false;

  const inWeek = (p: number, week: string) =>
    held[p].reduce((sum, s) => sum + (shifts[s].weekKey === week ? length[s] : 0), 0);

  function fits(p: number) {
    return held[p].every(
      (s) =>
        !gained[s] ||
        (held[p].every((other) => other === s || !clashes[s][other]) &&
          inWeek(p, shifts[s].weekKey) <= staff[p].maxWeekMinutes),
    );
  }

  /** True if someone gave up a shift they could have kept. */
  function needless() {
    return shifts.some((shift, s) => {
      const p = givenUpBy[s];
      return (
        p >= 0 &&
        !held[p].some((other) => clashes[s][other]) &&
        inWeek(p, shift.weekKey) + length[s] <= staff[p].maxWeekMinutes
      );
    });
  }

  function record() {
    if (staff.some((_, p) => gains[p] > 0 && !fits(p))) return;
    for (const [s, p] of locks) if (owner[s] !== p) return;
    const changes = shifts.flatMap((shift, s): Change[] =>
      gained[s] ? [{ shiftId: shift.id, from: original[s], to: staff[owner[s]].id }] : [],
    );
    const found: Found = {
      cost: [...cost],
      key: changes.map(({ shiftId, to }) => `${shiftId}>${to}`).join(),
      changes,
      uncovered: uncovered.map((s) => shifts[s].id).sort(),
    };
    if (!best || compareFound(found, best) < 0) best = found;
    if (kept.some(({ key }) => key === found.key) || needless()) return;
    kept.push(found);
    kept.sort(compareFound);
    if (kept.length > KEEP) kept.pop();
  }

  const fewestCovers = candidates.map((people) =>
    Math.min(...people.map((p) => staff[p].recentCovers)),
  );
  const noVolunteer = candidates.map((people, s) => !people.some((p) => volunteers[s][p]));
  /** Someone already helping can't also take a shift that clashes with one they've gained. */
  const blocked = (s: number, p: number) =>
    gains[p] > 0 && held[p].some((other) => gained[other] && clashes[s][other]);

  const deadEnds = findDeadEnds();
  /**
   * Shifts that can't be filled without leaving a gap somewhere, each with the shifts that
   * gap could be in. Starts by assuming everything can be filled and rules shifts out.
   */
  function findDeadEnds() {
    const dead = new Map<number, Set<number>>();
    for (let changed = true; changed; ) {
      changed = false;
      for (let s = 0; s < shifts.length; s++) {
        if (dead.has(s)) continue;
        const gapIn = new Set([s]);
        const blame = (others: number[]) =>
          others.forEach((o) => dead.get(o)?.forEach((gap) => gapIn.add(gap)));
        const stuck = candidates[s].every((p) => {
          if (original[s] === staff[p].id) return true;
          const clashing = held[p].filter((o) => clashes[s][o]);
          if (clashing.some((o) => started[o])) return true;
          const lost = clashing.find((o) => dead.has(o));
          if (lost !== undefined) {
            blame([lost]);
            return true;
          }
          const week = shifts[s].weekKey;
          const over = inWeek(p, week) + length[s] - staff[p].maxWeekMinutes;
          const movable = held[p].filter((o) => shifts[o].weekKey === week && !started[o]);
          const spare = movable.reduce((sum, o) => sum + (dead.has(o) ? 0 : length[o]), 0);
          if (over <= 0 || spare >= over) return false;
          blame(movable);
          return true;
        });
        if (stuck) {
          dead.set(s, gapIn);
          changed = true;
        }
      }
    }
    return dead;
  }

  /** Gaps this branch must end with. Dead ends only add up if their gaps can't be the same one. */
  function fewestGaps() {
    let gaps = cost[0];
    const counted = new Set(uncovered);
    for (const s of open) {
      const gapIn = deadEnds.get(s);
      if (!gapIn || [...gapIn].some((gap) => counted.has(gap))) continue;
      gaps++;
      gapIn.forEach((gap) => counted.add(gap));
    }
    return gaps;
  }

  /** The least this branch can still cost, given the shifts that have to be covered. */
  function leastCost(allowedGaps: number) {
    const least = [...cost];
    const separate: number[] = [];
    let blockedGaps = 0;
    for (const s of open) {
      if (candidates[s].every((p) => blocked(s, p))) {
        blockedGaps++;
        continue;
      }
      // Shifts that clash with each other, and with everyone helping so far, each need someone new.
      if (
        separate.every((other) => clashes[s][other]) &&
        candidates[s].every((p) => gains[p] === 0 || blocked(s, p))
      )
        separate.push(s);
    }
    least[0] = Math.max(cost[0] + blockedGaps, fewestGaps());
    // Any of these shifts might be one of the gaps still allowed, so those can't be counted.
    const gaps = Math.max(0, allowedGaps - cost[0] - blockedGaps);
    least[1] += Math.max(0, separate.length - gaps);
    if (gaps === 0 && least[0] === cost[0]) {
      for (const s of separate) {
        if (noVolunteer[s]) least[2]++;
        least[3] += fewestCovers[s];
      }
      for (const s of open) least[4] += length[s];
    }
    return least;
  }

  /** The most people a repair may involve for now. Raised step by step, so small repairs come first. */
  let mostPeople = 0;
  let cutShort = false;

  /** The cost only grows, so a branch that can't catch up is dropped. */
  function hopeless() {
    if (!best) return false;
    if (cost[0] > best.cost[0]) return true;
    const least = leastCost(best.cost[0]);
    return (
      least[0] > best.cost[0] ||
      (kept.length === KEEP && compareCost(least, kept[KEEP - 1].cost) > 0)
    );
  }

  function search() {
    if (outOfTime || hopeless()) return;
    if (steps++ % 256 === 0 && elapsedMs() > input.timeLimitMs) {
      outOfTime = true;
      return;
    }
    if (open.length === 0) return record();

    let next = 0;
    for (let i = 1; i < open.length; i++) {
      const gap = candidates[open[i]].length - candidates[open[next]].length;
      if (gap < 0 || (gap === 0 && open[i] < open[next])) next = i;
    }
    const [s] = open.splice(next, 1);
    const lock = locks.get(s);
    for (const p of candidates[s])
      if (p !== givenUpBy[s] && (lock === undefined || lock === p)) give(s, p);
    if (lock === undefined) {
      uncovered.push(s);
      cost[0]++;
      search();
      cost[0]--;
      uncovered.pop();
    }
    open.splice(next, 0, s);
  }

  /** Tries person `p` on shift `s`, on its own and by freeing one shift that is in the way. */
  function give(s: number, p: number) {
    const clashing = held[p].filter((other) => clashes[s][other]);
    if (clashing.some((other) => gained[other] || started[other])) return;
    const week = shifts[s].weekKey;
    const tooLong = inWeek(p, week) + length[s] > staff[p].maxWeekMinutes;
    // Hours only need freeing now, unless the same person may still pick up another open shift.
    const freeable =
      depth[s] >= input.maxChainLength
        ? []
        : held[p].filter(
            (other) =>
              !gained[other] &&
              !started[other] &&
              (clashes[s][other] ||
                (shifts[other].weekKey === week && (tooLong || open.length > 0))),
          );

    const newcomer = gains[p] === 0;
    if (newcomer && cost[1] >= mostPeople) {
      cutShort = true;
      return;
    }
    const reluctant = !volunteers[s][p];
    const before = [...cost];
    held[p].push(s);
    owner[s] = p;
    gained[s] = true;
    gains[p]++;
    if (newcomer) {
      cost[1]++;
      cost[3] += staff[p].recentCovers;
    }
    if (reluctant && unasked[p]++ === 0) cost[2]++;
    cost[4] += length[s];

    if (open.length > 0 || (clashing.length === 0 && !tooLong)) search();
    for (const other of freeable) {
      held[p].splice(held[p].indexOf(other), 1);
      owner[other] = -1;
      givenUpBy[other] = p;
      depth[other] = depth[s] + 1;
      open.push(other);
      search();
      open.splice(open.indexOf(other), 1);
      depth[other] = 1;
      givenUpBy[other] = -1;
      owner[other] = p;
      held[p].push(other);
    }

    before.forEach((value, i) => (cost[i] = value));
    if (reluctant) unasked[p]--;
    gains[p]--;
    gained[s] = false;
    owner[s] = -1;
    held[p].splice(held[p].indexOf(s), 1);
  }

  const gapsNeeded = fewestGaps();
  let proven = false;
  for (; !outOfTime; mostPeople++) {
    cutShort = false;
    search();
    if (outOfTime) break;
    // Anything not seen yet needs more people, so it can only win by leaving fewer gaps.
    proven = !cutShort || best?.cost[0] === gapsNeeded;
    const enough = kept.length === KEEP && kept[KEEP - 1].cost[0] === gapsNeeded;
    if (!cutShort || (proven && (enough || mostPeople > best!.cost[1]))) break;
  }

  const lockedConflict = best === undefined;
  const winner: Found = best ?? {
    cost: [opened.shiftIds.length, 0, 0, 0, 0],
    key: "",
    changes: [],
    uncovered: [...opened.shiftIds].sort(),
  };
  const repair = ({ cost, changes, uncovered }: Found): Repair => ({
    changes,
    uncoveredShiftIds: uncovered,
    score: toScore(cost),
    reasons: explain(changes, input),
  });
  return {
    best: repair(winner),
    alternatives: kept
      .filter(({ key, cost }) => key !== winner.key && cost[0] === winner.cost[0])
      .slice(0, KEEP - 1)
      .map(repair),
    provenBest: proven,
    blockers: findBlockers(winner, input, opened.staffIds),
    lockedConflict,
  };
}

const toScore = ([uncovered, peopleChanged, nonVolunteers, recentCovers, minutesMoved]: number[]): Score => ({
  uncovered,
  peopleChanged,
  nonVolunteers,
  recentCovers,
  minutesMoved,
});

/** Why each person can't simply take a shift that stays uncovered: the first rule in the way. */
function findBlockers({ changes, uncovered }: Found, input: SolveInput, absent: Id[]): Blocker[] {
  const owner = new Map(input.assignments.map(({ shiftId, staffId }) => [shiftId, staffId]));
  for (const { shiftId, to } of changes) owner.set(shiftId, to);
  return uncovered.flatMap((shiftId) => {
    owner.delete(shiftId);
    const shift = input.shifts.find(({ id }) => id === shiftId)!;
    return input.staff.flatMap((staff): Blocker[] => {
      if (absent.includes(staff.id)) return [{ shiftId, staffId: staff.id, rule: "ABSENT" }];
      const others = input.shifts.filter((s: Shift) => owner.get(s.id) === staff.id);
      const [rule] = gainRules(staff, shift, others, input);
      return rule ? [{ shiftId, staffId: staff.id, rule }] : [];
    });
  });
}
