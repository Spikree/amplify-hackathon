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

/** Whether someone has said yes to exactly this, down to what they'd give up or go past for it. */
export const isIn = (changes: Change[]) => (change: Change) =>
  changes.some(
    ({ shiftId, to, givesUp, overLimits }) =>
      shiftId === change.shiftId && to === change.to && givesUp === change.givesUp && !overLimits === !change.overLimits,
  );

/**
 * Whether some changes go with what someone said yes to. A plain yes can still become a swap, once
 * they've said yes to that as well.
 */
export const fits = (changes: Change[]) => (promise: Change) =>
  changes.some(
    ({ shiftId, to, givesUp, overLimits }) =>
      shiftId === promise.shiftId &&
      to === promise.to &&
      (!promise.givesUp || givesUp === promise.givesUp) &&
      (!promise.overLimits || overLimits),
  );

const repairsIn = ({ result, swaps, direct }: Plan): Repair[] => [
  result.best,
  ...result.alternatives,
  ...swaps,
  ...direct,
];

export const chosenRepair = ({ plan, chosen }: Pick<Arranging, "plan" | "chosen">): Repair | undefined =>
  plan && repairsIn(plan)[chosen];

/** The repairs to choose from. One that would break a promise isn't offered. */
export const optionsFor = ({ plan, chosen, agreed }: Arranging) =>
  (plan ? repairsIn(plan) : []).flatMap((repair, index) =>
    index === chosen || agreed.every(fits(repair.changes))
      ? { repair, index, isSwap: tradesIn(repair).length > 0, isDirect: !!plan?.direct.includes(repair) }
      : [],
  );

/** What a repair does, so the same one can be found again in a new plan. */
export const keyOf = ({ changes, uncoveredShiftIds }: Repair) =>
  [...changes.map(({ shiftId, to }) => `${shiftId}>${to}`), ...uncoveredShiftIds].join();

/** Where that repair is now. If it's no longer possible, this is the best one. */
export const indexOf = (plan: Plan, key: string | null) =>
  Math.max(0, repairsIn(plan).findIndex((repair) => keyOf(repair) === key));

/** Two people taking each other's shifts. `cover` is for someone who is out, and `back` is in return. */
export type Trade = { cover: Change; back: Change };

export const tradesIn = ({ changes }: Repair) =>
  changes.flatMap((cover): Trade[] => {
    const back = changes.find(
      ({ shiftId, from, to, givesUp }) =>
        from === cover.to &&
        to === cover.from &&
        // If they're both out, neither of them gives anything up, and either could come first.
        (cover.givesUp ? cover.givesUp === shiftId : !givesUp && cover.shiftId < shiftId),
    );
    return back ? [{ cover, back }] : [];
  });

/**
 * Every promise that's over once some cover isn't needed. If someone was giving up a shift for it,
 * they keep that, so nobody has to take it from them.
 */
export function promisesFor(agreed: Change[], isFor: (change: Change) => boolean) {
  const over = agreed.filter(isFor);
  for (const { givesUp } of over)
    over.push(...agreed.filter((change) => change.shiftId === givesUp && !over.includes(change)));
  return over;
}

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
  /** Shifts they've already said they'll work, even if they haven't heard about a swap yet. */
  saidYes: Change[];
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
    const promised = arranging.agreed.flatMap(({ shiftId, to }) => (to === staffId ? shiftId : []));
    return {
      staffId,
      changes: own,
      toAsk: own.filter((change) => !agreed(change)),
      saidYes: own.filter(({ shiftId }) => promised.includes(shiftId)),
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
