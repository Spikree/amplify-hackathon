import { dayAt, mondayOf } from "@/rota/time";
import { asShift, asStaff, settingsOf, type RotaShift, type RotaTeam } from "@/rota/week";
import { overlaps } from "@/solver/rules";
import type { Id, Range, SolveInput } from "@/solver/types";

/** What's saved about finding cover: who is out, what people said, and what happened. Pure logic. */

export type Reply = "yes" | "no" | "no_answer";
export type Absence = { id: Id; staffId: Id; range: Range };
/** A shift that was empty already, and needs someone. */
export type Wanted = { shiftId: Id; skillId: Id; range: Range };
/** A shift that nobody covered, and who was out. */
export type LeftEmpty = { shiftId: Id; staffId: Id };
export type Answer = { staffId: Id; shiftId: Id; reply: Reply };

/** Everything that goes in the permanent log. */
export type StepKind =
  | "out"
  | "back"
  /** They were removed from the team. */
  | "left_team"
  | "wanted"
  | "not_wanted"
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
  /** Soonest first. There's always this, or someone who is out. */
  wanted: Wanted[];
  /** In the order they were given. */
  answers: Answer[];
  /** How many shifts each person has covered in the last 28 days. */
  covers: Record<Id, number>;
};

/**
 * The weeks with shifts to cover, first to last. Someone is out for one shift, a day, or the rest
 * of a week, so each absence belongs to the week it starts in.
 */
export const weeksOf = ({ out, wanted }: Pick<OpenRepair, "out" | "wanted">, zone: string) =>
  [...new Set([...out, ...wanted].map(({ range }) => mondayOf(dayAt(range.start, zone))))].sort();

/**
 * The places someone is out for, each with what was marked. They're still on some of them, and
 * others were left empty.
 */
export const whoIsOut = (shifts: (Range & { id: Id; staffId: Id | null })[], absences: Absence[], left: LeftEmpty[]) =>
  new Map(
    shifts.flatMap((shift): [Id, Absence[]][] => {
      const during = absences.filter(({ range }) => overlaps(range, shift));
      const wasOn = (staffId: Id) => left.some((place) => place.shiftId === shift.id && place.staffId === staffId);
      const own = during.filter(({ staffId }) => (shift.staffId ? shift.staffId === staffId : wasOn(staffId)));
      // Two people could each have left it empty. One name is enough.
      return own.length ? [[shift.id, own.filter(({ staffId }) => staffId === own[0].staffId)]] : [];
    }),
  );

/** The answers once someone has said something new. What they said about other shifts still stands. */
export const withAnswer = (answers: Answer[], staffId: Id, shiftIds: Id[], reply: Reply): Answer[] => [
  ...answers.filter((answer) => answer.staffId !== staffId || !shiftIds.includes(answer.shiftId)),
  ...shiftIds.map((shiftId) => ({ staffId, shiftId, reply })),
];

/** The question for the solver: a saved rota, who is out, and everything people have said. */
export function solverInput({
  team,
  shifts,
  repair: { out, wanted, answers, covers },
  now,
}: {
  team: RotaTeam;
  /** Every week with a shift to cover, and the weeks on either side. */
  shifts: RotaShift[];
  repair: Pick<OpenRepair, "out" | "answers" | "covers"> & { wanted: Pick<Wanted, "shiftId">[] };
  now: number;
}): SolveInput {
  const owner = new Map(shifts.map(({ id, staffId }) => [id, staffId]));
  const latest = new Map(answers.map(({ staffId, reply }) => [staffId, reply]));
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
    wantedShiftIds: wanted.map(({ shiftId }) => shiftId),
    excludedStaffIds: answers.flatMap(({ staffId, reply }) => (reply === "no" ? staffId : [])),
    lastResortIds: team.staff.flatMap(({ id, canAsk }) =>
      canAsk && latest.get(id) !== "no_answer" ? [] : id,
    ),
    lockedChanges: answers.flatMap(({ staffId, shiftId, reply }) => {
      const from = owner.get(shiftId);
      // Nothing to change if the shift has gone, is already theirs, or can stay empty.
      const needed = from ? from !== staffId : wanted.some((shift) => shift.shiftId === shiftId);
      return reply === "yes" && from !== undefined && needed ? { shiftId, from, to: staffId } : [];
    }),
    maxChainLength: 3,
    timeLimitMs: 10_000,
  };
}
