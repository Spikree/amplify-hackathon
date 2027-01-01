import { gainRules, isVolunteer, lastResorts, minutes, openings, toCover } from "./rules";
import { solve } from "./solve";
import type { Change, Id, Repair, Shift, SolveInput, Staff } from "./types";

/** How many swaps to offer. */
const MOST = 5;

/** `person` covers `shift` for someone who is out, and they work `back` in return. */
type Trade = { shift: Shift; person: Staff; back: Shift; halves: Change[] };

/**
 * Ways for someone who is out to swap shifts with whoever covers for them, so nobody works an extra
 * one. Each is a whole repair, and covers as many shifts as the best one. `known` is every repair
 * found already, best first.
 */
export function findTrades(
  input: SolveInput,
  known: Repair[],
  elapsedMs: () => number,
  most = MOST,
): Repair[] {
  const seen = new Set(known.map(keyOf));
  const found: Repair[] = [];
  for (const { shift, back, halves } of inOrder(possibleTrades(input), input, known[0])) {
    if (found.length >= most || elapsedMs() > input.timeLimitMs) break;
    const agreed = input.lockedChanges.filter(({ shiftId }) => shiftId !== shift.id && shiftId !== back.id);
    const begun = elapsedMs();
    const { best, lockedConflict } = solve(
      { ...input, lockedChanges: [...agreed, ...halves], timeLimitMs: input.timeLimitMs / 20 },
      () => elapsedMs() - begun,
    );
    if (lockedConflict || best.score.uncovered > known[0].score.uncovered || seen.has(keyOf(best))) continue;
    seen.add(keyOf(best));
    found.push(best);
  }
  return found;
}

const keyOf = ({ changes }: Repair) => changes.map(({ shiftId, to }) => `${shiftId}>${to}`).join();

/** Every pair of shifts in the same week that two people could swap, without breaking a promise. */
function possibleTrades(input: SolveInput): Trade[] {
  const { shifts, lockedChanges: promises } = input;
  const people = new Map(input.staff.map((person) => [person.id, person]));
  const before = new Map(input.assignments.map(({ shiftId, staffId }) => [shiftId, staffId]));
  /** Who works what, once everyone has done what they've promised. */
  const after = new Map(before);
  for (const id of toCover(input)) after.delete(id);
  for (const { shiftId, to } of promises) after.set(shiftId, to);
  const held = new Map<Id, Shift[]>(input.staff.map(({ id }) => [id, []]));
  for (const shift of shifts) held.get(after.get(shift.id) ?? "")?.push(shift);
  const canTake = (person: Staff, gained: Shift, lost: Shift) => {
    const others = held.get(person.id)!.filter((shift) => shift !== gained && shift !== lost);
    return gainRules(person, gained, others, input).length === 0;
  };

  const opened = new Set(openings(input).shiftIds);
  return shifts.flatMap((shift) => {
    const out = people.get(before.get(shift.id) ?? "");
    if (!out || !opened.has(shift.id)) return [];
    const promise = promises.find(({ shiftId }) => shiftId === shift.id);
    return shifts.flatMap((back): Trade[] => {
      const person = people.get(before.get(back.id) ?? "");
      if (!person || person === out || back.weekKey !== shift.weekKey) return [];
      const keepsPromises =
        (!promise || (promise.to === person.id && (promise.givesUp ?? back.id) === back.id)) &&
        promises.every(
          ({ shiftId, to, givesUp }) =>
            (shiftId !== back.id || to === out.id) &&
            // One shift can't be given up for two.
            (givesUp !== back.id || shiftId === shift.id),
        );
      if (!keepsPromises || !canTake(person, shift, back) || !canTake(out, back, shift)) return [];
      // There's nothing to give up if they're out for it too.
      const givesUp = promise?.givesUp ?? (opened.has(back.id) ? undefined : back.id);
      const halves = [
        { shiftId: shift.id, from: out.id, to: person.id, givesUp },
        { shiftId: back.id, from: person.id, to: out.id },
      ];
      return [{ shift, person, back, halves }];
    });
  });
}

/** Whoever the best repair would ask anyway comes first. Everyone gets one turn before anyone gets two. */
function inOrder(trades: Trade[], input: SolveInput, best: Repair): Trade[] {
  const resorts = lastResorts(input);
  const ranked = trades
    .map((trade) => {
      const { shift, person, back } = trade;
      const isAsked = best.changes.some(({ shiftId, to }) => shiftId === shift.id && to === person.id);
      const rank = [
        isAsked ? 0 : 1,
        resorts.has(person.id) ? 1 : 0,
        isVolunteer(person, shift) ? 0 : 1,
        Math.abs(minutes(shift) - minutes(back)),
        person.recentCovers,
        // Whoever is out gets the most notice.
        -back.start,
      ];
      return { trade, rank, id: `${shift.id} ${person.id} ${back.id}` };
    })
    .sort((a, b) => {
      const at = a.rank.findIndex((part, i) => part !== b.rank[i]);
      return at >= 0 ? a.rank[at] - b.rank[at] : a.id < b.id ? -1 : 1;
    });
  const turns = new Map<Id, number>();
  return ranked
    .map(({ trade }) => {
      const turn = turns.get(trade.person.id) ?? 0;
      turns.set(trade.person.id, turn + 1);
      return { trade, turn };
    })
    .sort((a, b) => a.turn - b.turn)
    .map(({ trade }) => trade);
}
