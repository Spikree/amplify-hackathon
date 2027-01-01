import type { Plan } from "@/solver/plan";
import type { Change, Id, Repair } from "@/solver/types";

/**
 * Arranging cover: which repair to go for, who to call, and when the rota can change. Pure
 * logic, and the same for the demo and a real rota.
 */
export type Arranging = {
  /** Missing until the solver has answered for the first time. */
  plan?: Plan;
  /** A new repair is on its way, so this one can't be used. */
  planning: boolean;
  /** There is a repair to use, and the solver is still checking for a better one. */
  refining?: boolean;
  /** Which repair to go for. 0 is the best one. */
  chosen: number;
  /** Everything people have said yes to. */
  agreed: Change[];
  /** People who didn't answer. */
  noAnswer: Id[];
};

export const isIn = (changes: Change[]) => (change: Change) =>
  changes.some(({ shiftId, to }) => shiftId === change.shiftId && to === change.to);

const repairs = ({ plan }: Arranging): Repair[] =>
  plan ? [plan.result.best, ...plan.result.alternatives] : [];

export const chosenRepair = (arranging: Arranging): Repair | undefined =>
  repairs(arranging)[arranging.chosen];

/** The repairs to choose from. One that would break a promise isn't offered. */
export const optionsFor = (arranging: Arranging) =>
  repairs(arranging).flatMap((repair, index) =>
    index === arranging.chosen || arranging.agreed.every(isIn(repair.changes)) ? { repair, index } : [],
  );

/** Someone who comes off a shift that nobody else takes, to have time for another one. */
export type GivenUp = { shiftId: Id; staffId: Id };

/** `comesOff` says who would come off a shift. It's nobody if they're out, or it was empty already. */
export const givenUpIn = ({ uncoveredShiftIds }: Repair, comesOff: (shiftId: Id) => Id | null | undefined) =>
  uncoveredShiftIds.flatMap((shiftId): GivenUp[] => {
    const staffId = comesOff(shiftId);
    return staffId ? [{ shiftId, staffId }] : [];
  });

export type Call = {
  staffId: Id;
  /** Everything the repair needs them for, soonest first. */
  changes: Change[];
  /** The part they haven't said yes to. */
  toAsk: Change[];
  /** They didn't answer before. */
  tryAgain: boolean;
};

/** Who to call, soonest shift first. */
export function callList(arranging: Arranging, startOf: (shiftId: Id) => number): Call[] {
  const changes = [...(chosenRepair(arranging)?.changes ?? [])].sort(
    (a, b) => startOf(a.shiftId) - startOf(b.shiftId),
  );
  const agreed = isIn(arranging.agreed);
  return [...new Set(changes.map(({ to }) => to))].map((staffId) => {
    const own = changes.filter(({ to }) => to === staffId);
    return {
      staffId,
      changes: own,
      toAsk: own.filter((change) => !agreed(change)),
      tryAgain: arranging.noAnswer.includes(staffId),
    };
  });
}

/** What their next answer is about. After a yes to all of it, it means they've changed their mind. */
export const askedAbout = ({ changes, toAsk }: Call) => (toAsk.length ? toAsk : changes);

/** The rota changes only once everyone in the repair has said yes. */
export function readyToApply(arranging: Arranging) {
  const repair = chosenRepair(arranging);
  return (
    !arranging.planning &&
    !arranging.plan?.result.lockedConflict &&
    repair !== undefined &&
    repair.changes.every(isIn(arranging.agreed))
  );
}
