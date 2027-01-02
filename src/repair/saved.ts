import { dayAt, mondayOf } from "@/rota/time";
import { asShift, asStaff, groupBy, settingsOf, shiftKey, type RotaShift, type RotaTeam } from "@/rota/week";
import { overlaps } from "@/solver/rules";
import type { Change, Id, Range, SolveInput } from "@/solver/types";

/** What's saved about finding cover: who is out, what people said, and what happened. Pure logic. */

export type Reply = "yes" | "no" | "no_answer";
export type Absence = { id: Id; staffId: Id; range: Range };
/** A shift that was empty already, and needs someone. */
export type Wanted = { shiftId: Id; skillIds: Id[]; range: Range };
/** A shift that nobody covered, and who was out. */
export type LeftEmpty = { shiftId: Id; staffId: Id };
/** A shift someone is asked to work, and one of their own they'd come off, or whether it goes past their limits. */
export type Asked = Pick<Change, "shiftId" | "givesUp" | "overLimits">;
export type Answer = { staffId: Id; shiftId: Id; reply: Reply; givesUp?: Id | null; overLimits?: boolean };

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

/** Adds one line of the log to what happened. One answer about several shifts is one step. */
export function addStep(steps: Step[], { kind, at, staffId, shiftId }: Omit<Step, "shiftIds"> & { shiftId: Id | null }) {
  const last = steps.at(-1);
  if (last?.kind !== kind || last.staffId !== staffId || last.at !== at)
    steps.push({ kind, at, staffId, shiftIds: shiftId ? [shiftId] : [] });
  else if (shiftId) last.shiftIds.push(shiftId);
}

/** How many finished ones the Overview can show. */
export const mostPast = 200;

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
export const withAnswer = (answers: Answer[], staffId: Id, asked: Asked[], reply: Reply): Answer[] => [
  ...answers.filter((answer) => answer.staffId !== staffId || !asked.some(({ shiftId }) => shiftId === answer.shiftId)),
  // Only a yes is about what they'd give up or go past too.
  ...asked.map(({ shiftId, givesUp, overLimits }) => ({
    staffId,
    shiftId,
    reply,
    givesUp: reply === "yes" ? givesUp : null,
    overLimits: reply === "yes" && overLimits,
  })),
];

/**
 * When a shift needs several skills, the people on it have them between them. This makes each skill
 * one place's job, so whoever takes over that place has to have it. It's the job of someone who is
 * staying, if they can. Then it's whoever is out, and then an empty place. If nobody had a skill
 * and there's no empty place, the shift was already missing it, and that shouldn't stop a repair.
 */
export function skillJobs(
  shifts: RotaShift[],
  staff: Pick<RotaTeam["staff"][number], "id" | "skillIds">[],
  out: Pick<Absence, "staffId" | "range">[],
): Map<Id, Id[]> {
  const jobs = new Map<Id, Id[]>();
  const known = new Map(staff.map(({ id, skillIds }) => [id, skillIds]));
  const isOut = (shift: RotaShift) => out.some(({ staffId, range }) => staffId === shift.staffId && overlaps(range, shift));
  const several = shifts.filter(({ skillIds }) => skillIds.length > 1);
  for (const places of groupBy(several, shiftKey)) {
    const byId = places.toSorted((a, b) => (a.id < b.id ? -1 : 1));
    for (const { id } of byId) jobs.set(id, []);
    const who = places[0].skillIds.map((skillId) => {
      const has = byId.filter(({ staffId }) => staffId && known.get(staffId)?.includes(skillId));
      const staying = has.filter((place) => !isOut(place));
      return { skillId, could: staying.length ? staying : has.length ? has : byId.filter(({ staffId }) => !staffId) };
    });
    // Skills that fewer people have go first, so that the jobs are shared out.
    for (const { skillId, could } of who.sort((a, b) => a.could.length - b.could.length)) {
      const [least] = could.toSorted((a, b) => jobs.get(a.id)!.length - jobs.get(b.id)!.length);
      if (least) jobs.get(least.id)!.push(skillId);
    }
  }
  return jobs;
}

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
  repair: Pick<OpenRepair, "answers" | "covers"> & {
    out: Pick<Absence, "staffId" | "range">[];
    wanted: Pick<Wanted, "shiftId">[];
  };
  now: number;
}): SolveInput {
  const owner = new Map(shifts.map(({ id, staffId }) => [id, staffId]));
  const jobs = skillJobs(shifts, team.staff, out);
  const latest = new Map(answers.map(({ staffId, reply }) => [staffId, reply]));
  return {
    ...settingsOf(team),
    now,
    staff: team.staff.map((person) => ({
      ...asStaff(person),
      recentCovers: covers[person.id] ?? 0,
    })),
    shifts: shifts.map((shift) => ({ ...asShift(shift), mustHave: jobs.get(shift.id) })),
    assignments: shifts.flatMap(({ id, staffId }) => (staffId ? { shiftId: id, staffId } : [])),
    absences: out.map(({ staffId, range }) => ({ staffId, range })),
    wantedShiftIds: wanted.map(({ shiftId }) => shiftId),
    excludedStaffIds: answers.flatMap(({ staffId, reply }) => (reply === "no" ? staffId : [])),
    lastResortIds: team.staff.flatMap(({ id, canAsk }) =>
      canAsk && latest.get(id) !== "no_answer" ? [] : id,
    ),
    lockedChanges: answers.flatMap(({ staffId, shiftId, reply, givesUp, overLimits }) => {
      const from = owner.get(shiftId);
      // Nothing to change if the shift has gone, is already theirs, or can stay empty.
      const needed = from ? from !== staffId : wanted.some((shift) => shift.shiftId === shiftId);
      if (reply !== "yes" || from === undefined || !needed) return [];
      return {
        shiftId,
        from,
        to: staffId,
        givesUp: givesUp && owner.get(givesUp) === staffId ? givesUp : undefined,
        overLimits: overLimits || undefined,
      };
    }),
    maxChainLength: 3,
    timeLimitMs: 10_000,
  };
}
