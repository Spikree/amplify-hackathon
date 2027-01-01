import { gapBetween, isVolunteer, weekMinutes } from "./rules";
import type { Change, Id, Reason, SolveInput } from "./types";

/** Facts behind each choice, for the app to put into words. */
export function explain(changes: Change[], uncovered: Id[], input: SolveInput): Reason[] {
  const owner = new Map(input.assignments.map(({ shiftId, staffId }) => [shiftId, staffId]));
  for (const shiftId of uncovered) owner.delete(shiftId);
  for (const { shiftId, to } of changes) owner.set(shiftId, to);

  return changes.flatMap(({ shiftId, to }) => {
    const shift = input.shifts.find(({ id }) => id === shiftId)!;
    const staff = input.staff.find(({ id }) => id === to)!;
    const others = input.shifts.filter(({ id }) => id !== shiftId && owner.get(id) === to);
    const givenUp = changes.filter(({ from }) => from === to);
    const reason = (code: Reason["code"], values: Reason["values"] = {}): Reason => ({
      staffId: to,
      code,
      values: { shiftId, ...values },
    });
    /** Shifts on either side with no break, which make it one longer day. */
    const joined = changes.some((change) => change.to === to && change.overLimits)
      ? others.filter((other) => gapBetween(shift, other) === 0)
      : [];
    const rest = Math.min(...others.filter((other) => !joined.includes(other)).map((other) => gapBetween(shift, other)));

    return [
      ...shift.skillIds
        .filter((skillId) => staff.skillIds.includes(skillId))
        .map((skillId) => reason("SKILL", { skillId })),
      ...(isVolunteer(staff, shift) ? [reason("VOLUNTEERED")] : []),
      ...(givenUp.length > 0
        ? givenUp.map((change) => reason("SWAP", { givesUp: change.shiftId, takenBy: change.to }))
        : [reason("FREE")]),
      ...joined.map((other) =>
        reason(shift.end === other.start ? "RIGHT_BEFORE" : "RIGHT_AFTER", { other: other.id }),
      ),
      ...(Number.isFinite(rest) ? [reason("REST", { minutes: rest })] : []),
      reason("HOURS", {
        minutes: weekMinutes([shift, ...others], shift.weekKey),
        max: staff.maxWeekMinutes,
      }),
    ];
  });
}
