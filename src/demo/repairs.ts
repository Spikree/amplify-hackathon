import type * as server from "@/lib/repairs";
import { addStep, solverInput, withAnswer, type StepKind } from "@/repair/saved";
import { Refusal, why } from "@/rota/checks";
import { rotaTeam } from "@/rota/page";
import { addDays, dayAt, instantAt, mondayOf } from "@/rota/time";
import { findFault } from "@/solver/check";
import { contains, openings, overlaps } from "@/solver/rules";
import type { Id, Range } from "@/solver/types";
import { bumpWeeks, isBusy, openRepair, personIn, timesAway, type Cafe, type CafeRepair } from "./cafe";
import { getOpenRepair, getTeam } from "./read";

/**
 * Finding cover in the demo: what lib/repairs.ts and server/repairs.ts do, on the browser's copy.
 * Each of these changes `cafe`, or throws a Refusal. tests/backend/demo.test.ts checks that both
 * always end up the same.
 */

type Input<Name extends "markOut" | "saveAnswer" | "takeBack" | "applyRepair"> = Parameters<(typeof server)[Name]>[0];

// ---------- Helpers ----------

/** Adds to what happened, for the history. */
function record(now: number, { steps }: CafeRepair, ...happened: { kind: StepKind; staffId?: Id; shiftId?: Id }[]) {
  for (const { kind, staffId = null, shiftId = null } of happened) addStep(steps, { kind, at: now, staffId, shiftId });
}

/** The one under way, or a new one. */
function startRepair(cafe: Cafe, now: number): CafeRepair {
  const open = openRepair(cafe);
  if (open) return open;
  const made: CafeRepair = {
    id: crypto.randomUUID(),
    openedAt: now,
    coveredAt: null,
    closedAt: null,
    out: [],
    wanted: [],
    answers: [],
    steps: [],
    appliedId: null,
  };
  cafe.repairs.push(made);
  return made;
}

function mustBeOpen(cafe: Cafe, repairId: Id) {
  const open = openRepair(cafe);
  if (open?.id !== repairId) throw new Refusal(why.sorted);
  return open;
}

/** These shifts, as long as they're all still there. */
function shiftsOf({ shifts }: Cafe, ids: Id[]) {
  const found = shifts.filter(({ id }) => ids.includes(id));
  if (!ids.length || found.length !== new Set(ids).size) throw new Refusal(why.gone);
  return found;
}

/** Whether whoever is on a shift is out for it. */
const isOutFor = ({ shifts }: Cafe, { out }: CafeRepair, shiftId: Id) => {
  const shift = shifts.find(({ id }) => id === shiftId);
  return out.some(
    ({ staffId, range, cancelled }) => !cancelled && shift?.staffId === staffId && overlaps(range, shift),
  );
};

function addOut(
  cafe: Cafe,
  now: number,
  repair: CafeRepair,
  { staffId, shiftId, range }: { staffId: Id; shiftId: Id; range: Range },
) {
  const isKnown = repair.out.some((out) => !out.cancelled && out.staffId === staffId && contains(out.range, range));
  if (isKnown) return;
  repair.out.push({ id: crypto.randomUUID(), staffId, range, cancelled: false });
  // They can't cover for anyone else then.
  const then = cafe.shifts.flatMap((shift) => (overlaps(shift, range) ? shift.id : []));
  repair.answers = repair.answers.filter(
    (answer) => answer.reply !== "yes" || answer.staffId !== staffId || !then.includes(answer.shiftId),
  );
  record(now, repair, { kind: "out", staffId, shiftId });
}

/**
 * Drops every yes about these shifts, whether it was to work one or to give one up. If someone was
 * giving up a shift to cover one of these, they keep it, so nobody is needed for that any more.
 */
export function forgetYeses(cafe: Cafe, shiftIds: Id[]) {
  const repair = openRepair(cafe);
  if (!repair) return;
  const yeses = repair.answers.filter(({ reply }) => reply === "yes");
  const over = new Set(
    yeses.filter(({ shiftId, givesUp }) => shiftIds.includes(shiftId) || (givesUp && shiftIds.includes(givesUp))),
  );
  // Anything added on the way is gone through too.
  for (const { givesUp } of over)
    for (const yes of yeses) if (yes.shiftId === givesUp && !isOutFor(cafe, repair, givesUp)) over.add(yes);
  repair.answers = repair.answers.filter((answer) => !over.has(answer));
}

/** For someone who can come in after all. Nobody is needed for their shifts, and they aren't for anyone else's. */
function forgetCoverFor(cafe: Cafe, repair: CafeRepair, staffId: Id) {
  if (repair.closedAt !== null) return;
  const over = repair.answers.flatMap((answer) => {
    const place = cafe.shifts.find(({ id }) => id === answer.shiftId);
    const isTheirs = answer.reply === "yes" && place?.staffId && [place.staffId, answer.staffId].includes(staffId);
    const isNeeded =
      isOutFor(cafe, repair, answer.shiftId) || repair.answers.some(({ givesUp }) => givesUp === answer.shiftId);
    return isTheirs && !isNeeded ? answer.shiftId : [];
  });
  forgetYeses(cafe, over);
}

/** Stops looking for cover once nobody is out and no empty shift needs anyone. */
export function closeIfDone(cafe: Cafe, now: number) {
  const repair = openRepair(cafe);
  if (!repair) return;
  // Someone might have been put on an empty shift by hand.
  const filled = cafe.shifts.flatMap(({ id, staffId }) => (staffId && repair.wanted.includes(id) ? id : []));
  repair.wanted = repair.wanted.filter((id) => !filled.includes(id));
  if (repair.wanted.length || repair.out.some(({ cancelled }) => !cancelled)) return;
  repair.closedAt = now;
  if (filled.length) repair.coveredAt = now;
}

/** For someone who has been removed from the team, whether they were out or going to cover. */
export function leaveRepairs(cafe: Cafe, now: number, staffId: Id) {
  const open = openRepair(cafe);
  const wasOut = open?.out.some((absence) => absence.staffId === staffId && !absence.cancelled);
  for (const absence of cafe.repairs.flatMap(({ out }) => out)) if (absence.staffId === staffId) absence.cancelled = true;
  if (!open) return;
  open.answers = open.answers.filter((answer) => answer.staffId !== staffId);
  forgetCoverFor(cafe, open, staffId);
  if (wasOut) record(now, open, { kind: "left_team", staffId });
  closeIfDone(cafe, now);
}

// ---------- Who is out ----------

export function markOut(cafe: Cafe, now: number, { staffId, shiftId, length }: Input<"markOut">) {
  const zone = cafe.team.timezone;
  const own = cafe.shifts.filter((shift) => shift.staffId === staffId);
  const shift = own.find(({ id }) => id === shiftId);
  if (!shift || !personIn(cafe, staffId)) throw new Refusal(why.notOnShift);
  if (shift.start <= now) throw new Refusal(why.started);

  // A night shift belongs to the day it starts. So last night's isn't included, and tonight's is,
  // right to the end.
  const day = dayAt(shift.start, zone);
  const first = instantAt(day, 0, zone);
  const last = instantAt(length === "week" ? addDays(mondayOf(day), 7) : addDays(day, 1), 0, zone);
  const range =
    length === "shift"
      ? { start: shift.start, end: shift.end }
      : {
          start: Math.max(first, ...own.flatMap(({ start, end }) => (start < first || start <= now ? end : []))),
          end: Math.max(last, ...own.flatMap(({ start, end }) => (start >= first && start < last ? end : []))),
        };
  addOut(cafe, now, startRepair(cafe, now), { staffId, shiftId, range });
}

/** They can come in after all. They go back on any of their shifts that nobody took. */
export function cancelOut(cafe: Cafe, now: number, absenceIds: Id[]) {
  const back = cafe.repairs.flatMap((repair) =>
    repair.out.flatMap((absence) => (absenceIds.includes(absence.id) && !absence.cancelled ? { repair, absence } : [])),
  );
  if (!back.length || back.length !== new Set(absenceIds).size) throw new Refusal(why.gone);
  for (const { absence } of back) absence.cancelled = true;

  const again = back.flatMap(({ repair, absence: { staffId, range } }) => {
    const left = repair.steps.flatMap((step) =>
      step.kind === "left_empty" && step.staffId === staffId ? step.shiftIds : [],
    );
    return cafe.shifts.filter(
      (shift) =>
        left.includes(shift.id) &&
        !shift.staffId &&
        shift.end > now &&
        overlaps(shift, range) &&
        personIn(cafe, staffId) &&
        !isBusy(cafe, staffId, shift),
    ).map((shift) => ({ repair, staffId, shift }));
  });
  for (const { staffId, shift } of again) shift.staffId = staffId;
  bumpWeeks(cafe, again.map(({ shift }) => shift.week));
  forgetYeses(cafe, again.map(({ shift }) => shift.id));

  const people = new Map(back.map(({ repair, absence: { staffId } }) => [`${repair.id} ${staffId}`, { repair, staffId }]));
  for (const { repair, staffId } of people.values()) {
    forgetCoverFor(cafe, repair, staffId);
    const own = [...new Set(again.flatMap((taken) => (taken.repair === repair && taken.staffId === staffId ? taken.shift.id : [])))];
    if (own.length) record(now, repair, ...own.map((shiftId) => ({ kind: "back" as const, staffId, shiftId })));
    else record(now, repair, { kind: "back", staffId });
  }
  closeIfDone(cafe, now);
}

// ---------- Shifts nobody can work ----------

export function wantCover(cafe: Cafe, now: number, shiftIds: Id[]) {
  const shifts = shiftsOf(cafe, shiftIds);
  const isAway = (staffId: Id, shift: Range) => timesAway(cafe, staffId).some((range) => overlaps(range, shift));
  if (shifts.some((shift) => shift.staffId && !isAway(shift.staffId, shift))) throw new Refusal(why.filled);
  if (shifts.some(({ start }) => start <= now)) throw new Refusal(why.started);
  const repair = startRepair(cafe, now);
  for (const { id, staffId, start, end } of shifts)
    if (staffId) addOut(cafe, now, repair, { staffId, shiftId: id, range: { start, end } });
  const added = shifts.flatMap(({ id, staffId }) => (staffId || repair.wanted.includes(id) ? [] : id));
  repair.wanted.push(...added);
  record(now, repair, ...added.map((shiftId) => ({ kind: "wanted" as const, shiftId })));
}

export function stopLooking(cafe: Cafe, now: number, shiftIds: Id[]) {
  const repair = openRepair(cafe);
  if (!repair || !shiftIds.length || !shiftIds.every((id) => repair.wanted.includes(id))) throw new Refusal(why.gone);
  repair.wanted = repair.wanted.filter((id) => !shiftIds.includes(id));
  forgetYeses(cafe, shiftIds);
  record(now, repair, ...shiftIds.map((shiftId) => ({ kind: "not_wanted" as const, shiftId })));
  closeIfDone(cafe, now);
}

// ---------- What people say ----------

export function saveAnswer(cafe: Cafe, now: number, { incidentId, staffId, asked, reply }: Input<"saveAnswer">) {
  const repair = mustBeOpen(cafe, incidentId);
  const person = personIn(cafe, staffId);
  if (!person) throw new Refusal(why.gone);
  const shiftIds = asked.map(({ shiftId }) => shiftId);
  const isOut = ({ staffId: who, range, cancelled }: CafeRepair["out"][number]) =>
    who === staffId &&
    !cancelled &&
    cafe.shifts.some((shift) => shiftIds.includes(shift.id) && overlaps(shift, range));
  if (repair.out.some(isOut)) throw new Refusal(why.isOut(person.name));
  const shifts = shiftsOf(cafe, shiftIds);
  if (reply === "yes") {
    if (shifts.some(({ start }) => start <= now)) throw new Refusal(why.started);
    const taken = repair.answers.find(
      (answer) => answer.reply === "yes" && answer.staffId !== staffId && shiftIds.includes(answer.shiftId),
    );
    if (taken) throw new Refusal(why.saidYes(personIn(cafe, taken.staffId)!.name));
    const givenUp = asked.flatMap(({ givesUp }) => givesUp ?? []);
    const own = cafe.shifts.filter((shift) => shift.staffId === staffId && givenUp.includes(shift.id));
    if (own.length !== givenUp.length) throw new Refusal(why.outOfDate);
    if (own.some(({ start }) => start <= now)) throw new Refusal(why.started);
  }
  // In the order that the database gives them back.
  const inOrder = asked.toSorted((a, b) => (a.shiftId < b.shiftId ? -1 : 1));
  repair.answers = withAnswer(repair.answers, staffId, inOrder, reply);
  record(now, repair, ...shiftIds.map((shiftId) => ({ kind: reply, staffId, shiftId })));
}

/** Forgets one kind of answer from someone, for when the wrong button was pressed. */
export function takeBack(cafe: Cafe, now: number, { incidentId, staffId, reply }: Input<"takeBack">) {
  const repair = mustBeOpen(cafe, incidentId);
  const others = repair.answers.filter((answer) => answer.staffId !== staffId || answer.reply !== reply);
  if (others.length === repair.answers.length) throw new Refusal(why.gone);
  repair.answers = others;
  record(now, repair, { kind: "answer_cleared", staffId });
}

/** Lets go of every yes, when no repair can keep them all. */
export function startAgain(cafe: Cafe, now: number, repairId: Id) {
  const repair = mustBeOpen(cafe, repairId);
  repair.answers = repair.answers.filter(({ reply }) => reply !== "yes");
  record(now, repair, { kind: "started_again" });
}

// ---------- Changing the rota ----------

/** Makes every change in a repair, or none of them. Everything is checked again first. */
export function applyRepair(
  cafe: Cafe,
  now: number,
  { id, incidentId, changes, uncovered, versions }: Input<"applyRepair">,
) {
  if (cafe.repairs.some(({ appliedId }) => appliedId === id)) return;
  const repair = mustBeOpen(cafe, incidentId);
  const moved = [...changes.map(({ shiftId }) => shiftId), ...uncovered];
  const weeks = new Set(cafe.shifts.flatMap((shift) => (moved.includes(shift.id) ? shift.week : [])));
  const isSame = (week: string) =>
    versions.some((used) => used.week === week && used.version === cafe.versions[week]);
  if (![...weeks].every(isSame)) throw new Refusal(why.outOfDate);

  /** What the solver would be told if it were asked again right now. */
  const input = solverInput({
    team: rotaTeam(getTeam(cafe, now)),
    shifts: cafe.shifts,
    repair: getOpenRepair(cafe, now)!,
    now,
  });
  const owner = new Map(cafe.shifts.map(({ id, staffId }) => [id, staffId]));
  const steps = changes.map(({ shiftId, staffId, givesUp, overLimits }) => ({
    shiftId,
    from: owner.get(shiftId) ?? null,
    to: staffId,
    givesUp,
    overLimits,
  }));
  const fault = findFault(input, steps, uncovered);
  if (fault) throw new Refusal(fault === "NOT_AGREED" ? why.notAgreed : why.outOfDate);

  // Any other shift that needed someone is over, and nobody worked it.
  const missed = cafe.shifts.flatMap(({ id, staffId }) =>
    moved.includes(id) || !(isOutFor(cafe, repair, id) || repair.wanted.includes(id))
      ? []
      : { shiftId: id, staffId: staffId ?? undefined },
  );
  const opened = openings(input).shiftIds;
  /** With whoever was out, so they can go back on it if they come in after all. */
  const empty = [
    ...uncovered.map((shiftId) => ({
      shiftId,
      staffId: (opened.includes(shiftId) && owner.get(shiftId)) || undefined,
    })),
    ...missed,
  ];
  const taken = new Map<Id, Id | null>([
    ...empty.map(({ shiftId }): [Id, null] => [shiftId, null]),
    ...changes.map(({ shiftId, staffId }): [Id, Id] => [shiftId, staffId]),
  ]);
  const changed = cafe.shifts.filter((shift) => taken.has(shift.id));
  for (const shift of changed) shift.staffId = taken.get(shift.id)!;
  bumpWeeks(cafe, changed.map(({ week }) => week));

  repair.appliedId = id;
  repair.closedAt = now;
  repair.coveredAt = empty.length ? null : now;
  record(
    now,
    repair,
    { kind: "repair_applied" },
    ...changes.map(({ shiftId, staffId }) => ({ kind: "cover_applied" as const, staffId, shiftId })),
    ...empty.map((shift) => ({ kind: "left_empty" as const, ...shift })),
  );
}
