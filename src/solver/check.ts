import { breaksOnlyLimits, gainRules, isOverLimits, toCover } from "./rules";
import type { Change, Id, SolveInput } from "./types";

/** Why a repair can't be used. */
export type Fault =
  /** The rota, or who is out, isn't what the repair was made for. */
  | "OUT_OF_DATE"
  /** Someone in it hasn't said yes to exactly this. */
  | "NOT_AGREED"
  /** It would break a rule now. */
  | "BREAKS_A_RULE";

/**
 * Checks a whole repair against the rota as it is now, before it's saved. It shares the rules
 * with the search but not its code, so a mistake there can't reach a real rota.
 */
export function findFault(input: SolveInput, changes: Change[], uncovered: Id[]): Fault | undefined {
  const shifts = new Map(input.shifts.map((shift) => [shift.id, shift]));
  const people = new Map(input.staff.map((person) => [person.id, person]));
  const owner = new Map(input.assignments.map(({ shiftId, staffId }) => [shiftId, staffId]));
  const opened = toCover(input);
  const moved = [...changes.map(({ shiftId }) => shiftId), ...uncovered];

  const upToDate =
    new Set(moved).size === moved.length &&
    opened.every((id) => moved.includes(id)) &&
    // Nobody loses a shift, unless it's what they give up for another.
    moved.every((id) => shifts.has(id) && (opened.includes(id) || changes.some(({ givesUp }) => givesUp === id))) &&
    changes.every(
      ({ shiftId, from, to, givesUp }) =>
        (owner.get(shiftId) ?? null) === from &&
        (!givesUp || (moved.includes(givesUp) && owner.get(givesUp) === to)),
    );
  if (!upToDate) return "OUT_OF_DATE";

  const agreed = ({ shiftId, to, givesUp, overLimits }: Change) =>
    input.lockedChanges.some(
      (change) =>
        change.shiftId === shiftId &&
        change.to === to &&
        change.givesUp === givesUp &&
        !change.overLimits === !overLimits,
    );
  if (!changes.every(agreed)) return "NOT_AGREED";

  for (const id of uncovered) owner.delete(id);
  for (const { shiftId, to } of changes) owner.set(shiftId, to);
  const allowed = changes.every((change) => {
    const { shiftId, to } = change;
    const person = people.get(to);
    if (!person) return false;
    const others = input.shifts.filter(({ id }) => id !== shiftId && owner.get(id) === to);
    const broken = gainRules(person, shifts.get(shiftId)!, others, input);
    return broken.length === 0 || (isOverLimits(input, change) && breaksOnlyLimits(broken));
  });
  if (!allowed) return "BREAKS_A_RULE";
}
