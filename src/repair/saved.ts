import { asShift, asStaff, settingsOf, type RotaShift, type RotaTeam } from "@/rota/week";
import type { Id, Range, SolveInput } from "@/solver/types";

/** What's saved about finding cover: who is out, what people said, and what happened. Pure logic. */

export type Reply = "yes" | "no" | "no_answer";
export type Absence = { id: Id; staffId: Id; range: Range };
export type Answer = { staffId: Id; shiftId: Id; reply: Reply };

/** Everything that goes in the permanent log. */
export type StepKind =
  | "out"
  | "back"
  /** They were removed from the team. */
  | "left_team"
  | Reply
  | "answer_cleared"
  | "started_again"
  | "repair_applied"
  /** Someone new is on a shift. */
  | "cover_applied"
  | "left_empty";
export type Step = { kind: StepKind; at: number; staffId: Id | null; shiftIds: Id[] };

/** One that's finished. `coveredAt` is missing if a shift was left empty, or it was called off. */
export type PastRepair = {
  id: Id;
  openedAt: number;
  coveredAt: number | null;
  closedAt: number;
  out: { staffId: Id; range: Range }[];
  steps: Step[];
};

/** What's saved while a team is finding cover. There's at most one of these at a time. */
export type OpenRepair = {
  id: Id;
  openedAt: number;
  out: Absence[];
  answers: Answer[];
  /** How many shifts each person has covered in the last 28 days. */
  covers: Record<Id, number>;
};

/** The question for the solver: a saved rota, who is out, and everything people have said. */
export function solverInput({
  team,
  shifts,
  repair: { out, answers, covers },
  now,
}: {
  team: RotaTeam;
  /** Every week with a shift to cover, and the weeks on either side. */
  shifts: RotaShift[];
  repair: Pick<OpenRepair, "out" | "answers" | "covers">;
  now: number;
}): SolveInput {
  const owner = new Map(shifts.map(({ id, staffId }) => [id, staffId]));
  const whoSaid = (reply: Reply) =>
    answers.flatMap((answer) => (answer.reply === reply ? answer.staffId : []));
  return {
    ...settingsOf(team),
    now,
    staff: team.staff.map((person) => ({
      ...asStaff(person),
      recentCovers: covers[person.id] ?? 0,
    })),
    shifts: shifts.map(asShift),
    assignments: shifts.flatMap(({ id, staffId }) => (staffId ? { shiftId: id, staffId } : [])),
    absences: out.map(({ staffId, range }) => ({ staffId, range })),
    excludedStaffIds: whoSaid("no"),
    lastResortIds: [
      ...whoSaid("no_answer"),
      ...team.staff.flatMap(({ id, canAsk }) => (canAsk ? [] : id)),
    ],
    lockedChanges: answers.flatMap(({ staffId, shiftId, reply }) => {
      const from = owner.get(shiftId);
      // Nothing to change if the shift has gone, is empty anyway, or is already theirs.
      return reply !== "yes" || !from || from === staffId ? [] : { shiftId, from, to: staffId };
    }),
    maxChainLength: 3,
    timeLimitMs: 10_000,
  };
}
