import { solve } from "./solve";
import { findTrades } from "./trades";
import type { Repair, SolveInput, SolveResult } from "./types";

export type Plan = {
  result: SolveResult;
  /** More ways to do it, where someone who is out swaps shifts with whoever covers for them. */
  swaps: Repair[];
  /** A better repair that means dropping something already agreed. The manager decides. */
  withoutPromises?: SolveResult;
};

/** Works out the next repair to offer, after any mix of yes, no and no answer. */
export function plan(input: SolveInput, elapsedMs: () => number): Plan {
  // A second search may be needed, and then swaps. They share the time, so the whole answer stays
  // within the limit.
  const timeLimitMs = (input.timeLimitMs * 0.8) / (input.lockedChanges.length > 0 ? 2 : 1);
  const attempt = (lockedChanges: SolveInput["lockedChanges"]) => {
    const begun = elapsedMs();
    return solve({ ...input, lockedChanges, timeLimitMs }, () => elapsedMs() - begun);
  };

  const result = attempt(input.lockedChanges);
  const complete = !result.lockedConflict && result.best.score.uncovered === 0;
  const relaxed = complete || input.lockedChanges.length === 0 ? undefined : attempt([]);
  const better =
    relaxed && (result.lockedConflict || relaxed.best.score.uncovered < result.best.score.uncovered);
  return {
    result,
    swaps: result.lockedConflict ? [] : findTrades(input, [result.best, ...result.alternatives], elapsedMs),
    withoutPromises: better ? relaxed : undefined,
  };
}
