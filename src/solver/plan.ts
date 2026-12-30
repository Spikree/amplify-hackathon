import { solve } from "./solve";
import type { Id, SolveInput, SolveResult } from "./types";

export type PlanRequest = {
  /** `excludedStaffIds` holds the people who said no. */
  input: SolveInput;
  /** People who didn't answer. They are only used if nothing else works as well. */
  noAnswerIds: Id[];
};

export type Plan = {
  result: SolveResult;
  /** People who didn't answer, but are needed after all. */
  tryAgainIds: Id[];
  /** A better repair that means dropping something already agreed. The manager decides. */
  withoutPromises?: SolveResult;
};

/** Works out the next repair to offer, after any mix of yes, no and no answer. */
export function plan({ input, noAnswerIds }: PlanRequest, elapsedMs: () => number): Plan {
  // Up to four searches may be needed. They share the time, so the whole answer stays within the limit.
  const searches = (noAnswerIds.length > 0 ? 2 : 1) * (input.lockedChanges.length > 0 ? 2 : 1);
  const timeLimitMs = input.timeLimitMs / searches;
  const attempt = (over: Partial<SolveInput>) => {
    const begun = elapsedMs();
    return solve({ ...input, timeLimitMs, ...over }, () => elapsedMs() - begun);
  };
  const better = (a: SolveResult, b: SolveResult) =>
    (b.lockedConflict && !a.lockedConflict) || a.best.score.uncovered < b.best.score.uncovered;
  /** Skips people who didn't answer, unless that leaves more shifts uncovered. */
  const patient = (over: Partial<SolveInput>) => {
    const skipping = attempt({
      ...over,
      excludedStaffIds: [...input.excludedStaffIds, ...noAnswerIds],
    });
    const complete = !skipping.lockedConflict && skipping.best.score.uncovered === 0;
    if (complete || noAnswerIds.length === 0) return skipping;
    const asking = attempt(over);
    return better(asking, skipping) ? asking : skipping;
  };

  const result = patient({});
  const complete = !result.lockedConflict && result.best.score.uncovered === 0;
  const relaxed = !complete && input.lockedChanges.length > 0 ? patient({ lockedChanges: [] }) : undefined;
  return {
    result,
    tryAgainIds: noAnswerIds.filter((id) => result.best.changes.some(({ to }) => to === id)),
    withoutPromises: relaxed && better(relaxed, result) ? relaxed : undefined,
  };
}
