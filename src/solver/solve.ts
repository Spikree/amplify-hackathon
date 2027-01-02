import { explain } from "./reasons";
import {
  fixedRules,
  gainRules,
  isFixed,
  isOverLimits,
  isVolunteer,
  lastResorts,
  minutes,
  missingSkills,
  overlaps,
  pairRule,
  toCover,
} from "./rules";
import { shareOut, type Offer } from "./shareOut";
import type { Blocker, Change, Id, Repair, Score, Shift, SolveInput, SolveResult } from "./types";

/** How many repairs to keep: the best one and two alternatives. */
const KEEP = 3;
/** The most shifts to share out at once, because each one more doubles the work. */
const MOST_AT_ONCE = 8;

/** The parts of a cost, most important first: the ranking order in the spec. */
const [GAPS, RESORTS, PEOPLE, UNASKED, COVERS, MINUTES] = [0, 1, 2, 3, 4, 5];
/** Turns a cost into one number that keeps that order. Gaps are counted separately. */
const units = [0, 1e14, 1e12, 1e10, 1e6, 1];

/** Person `p` gains shift `s`, and gives up `freed` to make room, or -1. */
type Step = { s: number; p: number; freed: number };
type Found = { cost: number[]; key: string; changes: Change[]; uncovered: Id[]; steps: Step[] };

function compareCost(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
const compareFound = (a: Found, b: Found) =>
  compareCost(a.cost, b.cost) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/**
 * Finds the least disruptive repair, and keeps everything people have agreed to. If someone agreed
 * to go past their limits, they're treated as working that shift already. A limit the rota breaks
 * before the search starts never stops a repair.
 */
export function solve(input: SolveInput, elapsedMs: () => number): SolveResult {
  const opened = toCover(input).sort();
  const agreed = input.lockedChanges.filter(
    (change) => isOverLimits(input, change) && opened.includes(change.shiftId),
  );
  if (!agreed.length) return search(input, elapsedMs);
  const nothing: Repair = { changes: [], uncoveredShiftIds: opened, score: scoreOf([], opened, input), reasons: [] };
  const conflict = {
    best: nothing,
    alternatives: [],
    provenBest: true,
    blockers: findBlockers({ changes: [], uncovered: opened }, input),
    lockedConflict: true,
  };
  if (!agreed.every((change) => canKeep(change, input))) return conflict;
  const ids = new Set(agreed.map(({ shiftId }) => shiftId));
  const settled: SolveInput = {
    ...input,
    assignments: [
      ...input.assignments.filter(({ shiftId }) => !ids.has(shiftId)),
      ...agreed.map(({ shiftId, to }) => ({ shiftId, staffId: to })),
    ],
    // Whoever was on those is still out.
    lastResortIds: [...lastResorts(input)],
  };
  const result = search(settled, elapsedMs);
  const whole = ({ changes, uncoveredShiftIds }: Repair): Repair => {
    const all = [...agreed, ...changes].sort((a, b) => (a.shiftId < b.shiftId ? -1 : 1));
    return {
      changes: all,
      uncoveredShiftIds,
      score: scoreOf(all, uncoveredShiftIds, input),
      reasons: explain(all, uncoveredShiftIds, input),
    };
  };
  if (result.lockedConflict) return conflict;
  return { ...result, best: whole(result.best), alternatives: result.alternatives.map(whole) };
}

/** Nobody can be in two places, or work a shift they can't do, whatever they agreed to. */
function canKeep({ shiftId, to }: Change, input: SolveInput) {
  const shift = input.shifts.find(({ id }) => id === shiftId);
  const person = input.staff.find(({ id }) => id === to);
  if (!shift || !person || fixedRules(person, shift, input).length) return false;
  const moved = new Map(input.lockedChanges.map((change) => [change.shiftId, change.to]));
  const gone = toCover(input);
  return input.shifts.every(({ id, ...other }) => {
    const owner = input.assignments.find((assignment) => assignment.shiftId === id)?.staffId;
    const isTheirs = moved.has(id) ? moved.get(id) === to : owner === to && !gone.includes(id);
    return id === shiftId || !isTheirs || !overlaps(other, shift);
  });
}

export function scoreOf(changes: Change[], uncovered: Id[], input: SolveInput): Score {
  const resorts = lastResorts(input);
  const gains = changes.map(({ shiftId, to }) => ({
    shift: input.shifts.find(({ id }) => id === shiftId)!,
    person: input.staff.find(({ id }) => id === to)!,
  }));
  const people = new Set(gains.map(({ person }) => person));
  return {
    uncovered: uncovered.length,
    lastResorts: gains.filter(({ person }) => resorts.has(person.id)).length,
    peopleChanged: people.size,
    nonVolunteers: new Set(gains.flatMap(({ shift, person }) => (isVolunteer(person, shift) ? [] : person))).size,
    recentCovers: [...people].reduce((sum, { recentCovers }) => sum + recentCovers, 0),
    minutesMoved: gains.reduce((sum, { shift }) => sum + minutes(shift), 0),
  };
}

/**
 * First it shares the shifts out among people who can simply
 * take them. Then it looks for swaps that do better, by depth-first search with branch and bound.
 * The timer is passed in, so the solver never reads a clock itself.
 */
function search(input: SolveInput, elapsedMs: () => number): SolveResult {
  const staff = [...input.staff].sort((a, b) => (a.id < b.id ? -1 : 1));
  const shifts = [...input.shifts].sort((a, b) => (a.id < b.id ? -1 : 1));
  const personAt = new Map(staff.map(({ id }, i) => [id, i]));
  const shiftAt = new Map(shifts.map(({ id }, i) => [id, i]));

  const original: (Id | null)[] = shifts.map(() => null);
  for (const { shiftId, staffId } of input.assignments) {
    const s = shiftAt.get(shiftId);
    if (s !== undefined) original[s] = staffId;
  }
  const opened = toCover(input);
  const resorts = lastResorts(input);
  const isOpening = new Set(opened);
  const owner = original.map((id, s) =>
    id === null || isOpening.has(shifts[s].id) ? -1 : (personAt.get(id) ?? -1),
  );
  const held: number[][] = staff.map(() => []);
  owner.forEach((p, s) => p >= 0 && held[p].push(s));
  const locks = new Map(
    input.lockedChanges.map(({ shiftId, to }) => [shiftAt.get(shiftId) ?? -1, personAt.get(to) ?? -1]),
  );
  /** What people said they'd give up for a shift. Nothing more can be taken from them for it. */
  const givenUpFor = new Map(
    input.lockedChanges.flatMap(({ shiftId, givesUp }) => (givesUp ? [[shiftAt.get(shiftId), givesUp]] : [])),
  );

  // Everything that never changes during the search is worked out once.
  const length = shifts.map(minutes);
  const started = shifts.map((shift) => isFixed(shift, input));
  const weeks = [...new Set(shifts.map(({ weekKey }) => weekKey))];
  const weekOf = shifts.map(({ weekKey }) => weeks.indexOf(weekKey));
  const clashes = shifts.map(() => new Uint8Array(shifts.length));
  /** Shifts that clash with one in another week, like Sunday night with Monday morning. */
  const onEdge = shifts.map(() => false);
  for (let a = 0; a < shifts.length; a++)
    for (let b = 0; b <= a; b++) {
      if (!pairRule(shifts[a], shifts[b], input.minRestMinutes)) continue;
      clashes[a][b] = clashes[b][a] = 1;
      if (weekOf[a] !== weekOf[b]) onEdge[a] = onEdge[b] = true;
    }
  const lastResort = staff.map(({ id }) => resorts.has(id));
  const volunteers = shifts.map((shift) => staff.map((person) => isVolunteer(person, shift)));
  const candidates = shifts.map((shift, s) =>
    staff
      .flatMap((person, p) => (fixedRules(person, shift, input).length === 0 ? p : []))
      .sort(
        (a, b) =>
          Number(lastResort[a]) - Number(lastResort[b]) ||
          Number(volunteers[s][b]) - Number(volunteers[s][a]) ||
          staff[a].recentCovers - staff[b].recentCovers ||
          a - b,
      ),
  );
  const canTake = candidates.map((people) => {
    const row = new Uint8Array(staff.length);
    for (const p of people) row[p] = 1;
    return row;
  });
  const anyVolunteers = candidates.some((people, s) => people.some((p) => volunteers[s][p]));
  const fewestCovers = candidates.map((people) =>
    Math.min(...people.map((p) => staff[p].recentCovers)),
  );
  const noVolunteer = candidates.map((people, s) => !people.some((p) => volunteers[s][p]));
  const onlyResorts = candidates.map((people) => people.every((p) => lastResort[p]));
  const shortest = Math.min(...length.filter((_, s) => !started[s]));

  // ---------- Where the search has got to ----------

  const open = opened.map((id) => shiftAt.get(id)!);
  const steps: Step[] = [];
  let swaps = 0;
  /** Minutes each person can still work in each week. */
  const spare = staff.map(({ maxWeekMinutes }, p) =>
    weeks.map((_, w) => held[p].reduce((left, s) => left - (weekOf[s] === w ? length[s] : 0), maxWeekMinutes)),
  );
  const depth = shifts.map(() => 1);
  const givenUpBy = shifts.map(() => -1);
  const gained = shifts.map(() => false);
  const gains = staff.map(() => 0);
  const unasked = staff.map(() => 0);
  const uncovered: number[] = [];
  const cost = units.map(() => 0);

  /** Agreed changes to shifts that someone else is still on, so they need a swap. */
  const agreedSwaps = [...locks].filter(([s, p]) => s >= 0 && owner[s] >= 0 && owner[s] !== p);
  /** Whoever has to gain a shift: anyone who said yes, and whoever they're making room for. */
  const mustGain = new Set([
    ...[...locks].flatMap(([s, p]) => (p >= 0 && owner[s] !== p ? p : [])),
    ...agreedSwaps.map(([s]) => owner[s]),
  ]);
  let stillToGain = mustGain.size;

  function gain(s: number, p: number) {
    steps.push({ s, p, freed: -1 });
    held[p].push(s);
    owner[s] = p;
    gained[s] = true;
    spare[p][weekOf[s]] -= length[s];
    if (gains[p]++ === 0) {
      cost[PEOPLE]++;
      cost[COVERS] += staff[p].recentCovers;
      if (mustGain.has(p)) stillToGain--;
    }
    if (lastResort[p]) cost[RESORTS]++;
    if (!volunteers[s][p] && unasked[p]++ === 0) cost[UNASKED]++;
    cost[MINUTES] += length[s];
  }
  function undoGain() {
    const { s, p } = steps.pop()!;
    held[p].splice(held[p].lastIndexOf(s), 1);
    owner[s] = -1;
    gained[s] = false;
    spare[p][weekOf[s]] += length[s];
    if (--gains[p] === 0) {
      cost[PEOPLE]--;
      cost[COVERS] -= staff[p].recentCovers;
      if (mustGain.has(p)) stillToGain++;
    }
    if (lastResort[p]) cost[RESORTS]--;
    if (!volunteers[s][p] && --unasked[p] === 0) cost[UNASKED]--;
    cost[MINUTES] -= length[s];
  }

  /** Whoever just gained a shift gives up `other` to make room, so it needs someone new. */
  function giveUp(other: number) {
    const step = steps[steps.length - 1];
    step.freed = other;
    swaps++;
    held[step.p].splice(held[step.p].indexOf(other), 1);
    owner[other] = -1;
    spare[step.p][weekOf[other]] += length[other];
    givenUpBy[other] = step.p;
    depth[other] = depth[step.s] + 1;
    open.push(other);
  }
  function undoGiveUp() {
    const step = steps[steps.length - 1];
    const other = step.freed;
    open.splice(open.indexOf(other), 1);
    depth[other] = 1;
    givenUpBy[other] = -1;
    spare[step.p][weekOf[other]] -= length[other];
    owner[other] = step.p;
    held[step.p].push(other);
    swaps--;
    step.freed = -1;
  }

  function leave(s: number) {
    uncovered.push(s);
    cost[GAPS]++;
  }
  function undoLeave() {
    uncovered.pop();
    cost[GAPS]--;
  }

  // ---------- Keeping the best ----------

  let best: Found | undefined;
  const kept: Found[] = [];
  /** Every repair without a swap has been found already. */
  let settled = false;

  const fits = (p: number) =>
    held[p].every(
      (s) =>
        !gained[s] ||
        (spare[p][weekOf[s]] >= 0 && held[p].every((other) => other === s || !clashes[s][other])),
    );

  /** True if someone gave up a shift they could have kept. */
  const needless = () =>
    steps.some(
      ({ p, freed }) =>
        freed >= 0 &&
        spare[p][weekOf[freed]] >= length[freed] &&
        !held[p].some((other) => clashes[freed][other]),
    );

  function record() {
    if (settled && !swaps) return;
    if (!steps.every(({ p }) => fits(p))) return;
    for (const [s, p] of locks) if (owner[s] !== p) return;
    const changes = steps
      .toSorted((a, b) => a.s - b.s)
      .map(({ s, p, freed }): Change => ({
        shiftId: shifts[s].id,
        from: original[s],
        to: staff[p].id,
        givesUp: freed >= 0 ? shifts[freed].id : givenUpFor.get(s),
      }));
    const found: Found = {
      cost: [...cost],
      key: changes.map(({ shiftId, to }) => `${shiftId}>${to}`).join(),
      changes,
      uncovered: uncovered.map((s) => shifts[s].id).sort(),
      steps: steps.map((step) => ({ ...step })),
    };
    if (!best || compareFound(found, best) < 0) best = found;
    if (kept.some(({ key }) => key === found.key) || needless()) return;
    kept.push(found);
    kept.sort(compareFound);
    if (kept.length > KEEP) kept.pop();
  }

  // ---------- People who can simply take the shifts ----------

  /** Every set of these shifts that one person could take on top of their own. */
  function offersFrom(p: number, wanted: number[]): Offer[] {
    const offers: Offer[] = [];
    const before = [...cost];
    function add(from: number, shifts: number) {
      if (shifts)
        offers.push({
          person: p,
          shifts,
          cost: units.reduce((sum, unit, i) => sum + unit * (cost[i] - before[i]), 0),
        });
      for (let i = from; i < wanted.length; i++) {
        const s = wanted[i];
        if (
          !canTake[s][p] ||
          (locks.get(s) ?? p) !== p ||
          p === givenUpBy[s] ||
          spare[p][weekOf[s]] < length[s] ||
          held[p].some((other) => clashes[s][other])
        )
          continue;
        gain(s, p);
        add(i + 1, shifts | (1 << i));
        undoGain();
      }
    }
    add(0, 0);
    return offers;
  }

  /** Fills as many open shifts as it can without any swaps, in the best few ways there are. */
  function shareOpenShifts(wanted = open.toSorted((a, b) => a - b)) {
    const now = wanted.slice(0, MOST_AT_ONCE);
    const later = wanted.slice(MOST_AT_ONCE);
    const agreed = now.reduce((all, s, i) => (locks.has(s) ? all | (1 << i) : all), 0);
    const ways = shareOut(now.length, staff.map((_, p) => offersFrom(p, now)), KEEP)
      .flatMap((ways, covered) => ((covered & agreed) === agreed ? ways : []))
      .map((way) => ({ ...way, gaps: way.who.filter((p) => p < 0).length }))
      .sort((a, b) => a.gaps - b.gaps || a.cost - b.cost);
    const last = ways[KEEP - 1];
    for (const { who, gaps, cost } of later.length ? ways.slice(0, 1) : ways) {
      if (last && (gaps > last.gaps || (gaps === last.gaps && cost > last.cost))) break;
      now.forEach((s, i) => (who[i] < 0 ? leave(s) : gain(s, who[i])));
      if (later.length) shareOpenShifts(later);
      else record();
      who.forEach((p) => (p < 0 ? undoLeave() : undoGain()));
    }
  }

  // ---------- Limits on what a branch could still become ----------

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
          const over = length[s] - spare[p][weekOf[s]];
          const movable = held[p].filter((o) => weekOf[o] === weekOf[s] && !started[o]);
          const room = movable.reduce((sum, o) => sum + (dead.has(o) ? 0 : length[o]), 0);
          if (over <= 0 || room >= over) return false;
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
    let gaps = cost[GAPS];
    const counted = new Set(uncovered);
    for (const s of open) {
      const gapIn = deadEnds.get(s);
      if (!gapIn || [...gapIn].some((gap) => counted.has(gap))) continue;
      gaps++;
      gapIn.forEach((gap) => counted.add(gap));
    }
    return gaps;
  }

  /** The most people a repair may involve for now. Raised step by step, so small repairs come first. */
  let mostPeople = 0;
  /** Something was left out only because it needs more people. */
  let cutShort = false;

  /** The least this branch can still cost, given how many more gaps it may leave. */
  function leastCost(gapsLeft: number) {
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
        steps.every(({ p }) => !canTake[s][p] || blocked(s, p))
      )
        separate.push(s);
    }
    least[GAPS] = Math.max(cost[GAPS] + blockedGaps, fewestGaps());
    // Any of these shifts might be one of the gaps still allowed, so those can't be counted.
    const gaps = Math.max(0, gapsLeft - blockedGaps);
    // Repairs with fewer people than this were all tried before.
    const people = Math.max(cost[PEOPLE] + Math.max(stillToGain, separate.length - gaps), mostPeople);
    least[PEOPLE] = people;
    if (!anyVolunteers) least[UNASKED] = people;
    if (gaps === 0 && least[GAPS] === cost[GAPS]) {
      for (const s of separate) {
        if (anyVolunteers && noVolunteer[s]) least[UNASKED]++;
        least[COVERS] += fewestCovers[s];
      }
      for (const s of open) {
        if (onlyResorts[s]) least[RESORTS]++;
        least[MINUTES] += length[s];
      }
      // Only a repair with a swap would be new, and a swap moves another shift.
      if (settled && !swaps) least[MINUTES] += shortest;
    }
    return least;
  }

  /** Everyone who could help, with the most spare hours first, for each week. */
  const roomiest = weeks.map((_, w) =>
    staff
      .flatMap((_, p) => (spare[p][w] > 0 && canTake.some((row) => row[p]) ? { p, minutes: spare[p][w] } : []))
      .sort((a, b) => b.minutes - a.minutes),
  );

  /**
   * Whether there are enough hours for the open shifts. Swaps only pass hours around, so whoever
   * is helping, and whoever may still join them, need room for all of it between them.
   */
  function enoughHours(gapsLeft: number) {
    for (const w of new Set(open.map((s) => weekOf[s]))) {
      const wanted = open.flatMap((s) => (weekOf[s] === w ? length[s] : [])).sort((a, b) => b - a);
      let short = wanted.slice(gapsLeft).reduce((sum, minutes) => sum + minutes, 0);
      if (!short) continue;
      const helping = new Set(steps.map(({ p }) => p));
      for (const p of helping) {
        const tied = held[p].some((s) => gained[s] && weekOf[s] === w);
        short -= tied ? spare[p][w] : Math.max(0, spare[p][w]);
      }
      let places = mostPeople - cost[PEOPLE];
      for (const { p, minutes } of roomiest[w]) {
        if (short <= 0) break;
        if (helping.has(p)) continue;
        if (places-- <= 0) {
          cutShort = true;
          return false;
        }
        short -= minutes;
      }
      if (short > 0) return false;
    }
    return true;
  }

  /** The cost only grows, so a branch that can't catch up is dropped. */
  function hopeless() {
    if (!best) return false;
    const gapsLeft = best.cost[GAPS] - cost[GAPS];
    if (gapsLeft < 0) return true;
    const least = leastCost(gapsLeft);
    const last = kept[KEEP - 1];
    if (least[GAPS] > best.cost[GAPS] || (last && compareCost(least, last.cost) > 0)) return true;
    if (least[PEOPLE] <= mostPeople) return !enoughHours(gapsLeft);
    cutShort = true;
    return true;
  }

  // ---------- Searching for swaps ----------

  let looks = 0;
  let deadline = input.timeLimitMs;
  let outOfTime = false;

  function explore() {
    if (outOfTime || hopeless()) return;
    if (looks++ % 256 === 0 && elapsedMs() > deadline) {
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
      leave(s);
      explore();
      undoLeave();
    }
    open.splice(next, 0, s);
  }

  /** Tries person `p` on shift `s`, on its own and by freeing one shift that is in the way. */
  function give(s: number, p: number) {
    const clashing = held[p].filter((other) => clashes[s][other]);
    if (clashing.some((other) => gained[other] || started[other])) return;
    if (gains[p] === 0 && cost[PEOPLE] + (mustGain.has(p) ? 0 : stillToGain) >= mostPeople) {
      cutShort = true;
      return;
    }
    const week = weekOf[s];
    const tooLong = spare[p][week] < length[s];
    // Hours only need freeing now, unless the same person may still pick up another open shift.
    const freeable =
      depth[s] >= input.maxChainLength || givenUpFor.has(s)
        ? []
        : held[p].filter(
            (other) =>
              !gained[other] &&
              !started[other] &&
              (clashes[s][other] || (weekOf[other] === week && (tooLong || open.length > 0))),
          );
    gain(s, p);
    // A clash is best freed by the first shift in the chain, so it's never left for later there.
    if (clashing.length === 0 ? canRecover(p, week) : depth[s] > 1 && open.length > 0) explore();
    for (const other of freeable) {
      giveUp(other);
      if (canRecover(p, week)) explore();
      undoGiveUp();
    }
    undoGain();
  }

  /** Whether someone over their hours could still get back under them, by trading more shifts. */
  function canRecover(p: number, week: number) {
    const over = -spare[p][week];
    if (over <= 0) return true;
    if (open.length === 0 || input.maxChainLength < 2) return false;
    let saving = 0;
    for (const s of held[p])
      if (weekOf[s] === week && !gained[s] && !started[s])
        // Trading a shift only helps if the new one is shorter, or is in another week.
        saving = Math.max(saving, onEdge[s] ? length[s] : length[s] - shortest);
    return over <= saving * open.length * input.maxChainLength;
  }

  /** Lets in one more person at a time. True once nothing better is possible. */
  function searchWider(until: number) {
    deadline = until;
    outOfTime = false;
    looks = 0;
    for (mostPeople = Math.max(1, cost[PEOPLE] + stillToGain); ; mostPeople++) {
      cutShort = false;
      explore();
      if (outOfTime) return false;
      if (!cutShort || mostPeople >= staff.length) return true;
      // Anything not seen yet needs more people, so it can only win by leaving fewer gaps.
      if (!best || best.cost[GAPS] > gapsNeeded || best.cost[RESORTS] > 0) continue;
      const last = kept[KEEP - 1]?.cost;
      const enough =
        last && last[GAPS] === gapsNeeded && last[RESORTS] === 0 && last[PEOPLE] <= mostPeople;
      if (best.cost[PEOPLE] <= mostPeople && (enough || best.cost[PEOPLE] < mostPeople)) return true;
    }
  }

  /** Goes back to a repair that leaves gaps, to try to fill those too. */
  function buildOn({ steps }: Found, more: () => void) {
    for (const { s, p, freed } of steps) {
      open.splice(open.indexOf(s), 1);
      gain(s, p);
      if (freed >= 0) giveUp(freed);
    }
    more();
    for (const { s, freed } of steps.toReversed()) {
      if (freed >= 0) undoGiveUp();
      undoGain();
      open.push(s);
    }
  }

  /**
   * Finds ways to keep the swaps people have agreed to, then shares out whatever is left. The
   * shifts they'd take are still someone's, who only gives one up in return for another.
   */
  function keepAgreed(swapsLeft: number) {
    const stillHeld = agreedSwaps.filter(([s]) => owner[s] >= 0 && !gained[s]).map(([s]) => s);
    if (stillHeld.length === 0) return shareOpenShifts();
    if (stillHeld.length > swapsLeft || elapsedMs() > input.timeLimitMs * 0.2) return;
    const spares = stillHeld.length < swapsLeft;
    for (const s of [...open]) {
      if (depth[s] >= input.maxChainLength || givenUpFor.has(s)) continue;
      for (const p of spares ? candidates[s] : new Set(stillHeld.map((other) => owner[other]))) {
        if (!canTake[s][p] || (locks.get(s) ?? p) !== p || p === givenUpBy[s]) continue;
        for (const other of held[p].filter((o) => !gained[o] && !started[o])) {
          if (!clashes[s][other] && weekOf[s] !== weekOf[other]) continue;
          // A swap nobody has agreed to is only worth it if it makes room for one they have.
          const useful = stillHeld.some((o) => o === other || canTake[other][owner[o]]);
          if (spares ? !useful : !stillHeld.includes(other)) continue;
          open.splice(open.indexOf(s), 1);
          gain(s, p);
          giveUp(other);
          if (fits(p)) keepAgreed(swapsLeft - 1);
          undoGiveUp();
          undoGain();
          open.push(s);
        }
      }
    }
  }

  const gapsNeeded = fewestGaps();
  if (agreedSwaps.length === 0) {
    shareOpenShifts();
    settled = open.length <= MOST_AT_ONCE;
  }
  // Each of those swaps might need one more swap, by someone who hasn't answered yet.
  for (let more = 0; !best && more <= agreedSwaps.length && agreedSwaps.length; more++)
    keepAgreed(agreedSwaps.length + more);
  if (best && best.cost[GAPS] > gapsNeeded)
    buildOn(best, () => searchWider(input.timeLimitMs * 0.4));
  const proven = searchWider(input.timeLimitMs);

  const lockedConflict = best === undefined;
  const winner: Found = best ?? {
    cost: [opened.length, 0, 0, 0, 0, 0],
    key: "",
    changes: [],
    uncovered: opened.toSorted(),
    steps: [],
  };
  const repair = ({ cost, changes, uncovered }: Found): Repair => ({
    changes,
    uncoveredShiftIds: uncovered,
    score: toScore(cost),
    reasons: explain(changes, uncovered, input),
  });
  return {
    best: repair(winner),
    alternatives: kept
      .filter(
        ({ key, cost }) =>
          key !== winner.key && cost[GAPS] === winner.cost[GAPS] && cost[RESORTS] === winner.cost[RESORTS],
      )
      .slice(0, KEEP - 1)
      .map(repair),
    provenBest: proven,
    blockers: findBlockers(winner, input),
    lockedConflict,
  };
}

const toScore = ([uncovered, lastResorts, peopleChanged, nonVolunteers, recentCovers, minutesMoved]: number[]): Score => ({
  uncovered,
  lastResorts,
  peopleChanged,
  nonVolunteers,
  recentCovers,
  minutesMoved,
});

/** Why each person can't simply take a shift that stays uncovered: the first rule in the way. */
function findBlockers({ changes, uncovered }: Pick<Found, "changes" | "uncovered">, input: SolveInput): Blocker[] {
  const owner = new Map(input.assignments.map(({ shiftId, staffId }) => [shiftId, staffId]));
  for (const { shiftId, to } of changes) owner.set(shiftId, to);
  return uncovered.flatMap((shiftId) => {
    owner.delete(shiftId);
    const shift = input.shifts.find(({ id }) => id === shiftId)!;
    return input.staff.flatMap((staff): Blocker[] => {
      const others = input.shifts.filter((s: Shift) => owner.get(s.id) === staff.id);
      const [rule] = gainRules(staff, shift, others, input);
      const missing = rule === "MISSING_SKILL" && { skillIds: missingSkills(staff, shift) };
      return rule ? [{ shiftId, staffId: staff.id, rule, ...missing }] : [];
    });
  });
}
