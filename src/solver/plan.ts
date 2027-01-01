import { findDirect } from "./direct";
import { solve } from "./solve";
import { findTrades } from "./trades";
import type { Repair, SolveInput, SolveResult } from "./types";

export type Plan = {
  result: SolveResult;
  /** More ways to do it, where someone who is out swaps shifts with whoever covers for them. */
  swaps: Repair[];
  /** Ways to leave everyone else's shifts alone, if the best repair can't. Some go past a limit. */
  direct: Repair[];
  /** A better repair that means dropping something already agreed. The manager decides. */
  withoutPromises?: SolveResult;
};

/** Works out the next repair to offer, after any mix of yes, no and no answer. */
export function plan(input: SolveInput, elapsedMs: () => number): Plan {
  // A second search may be needed, and then the other ways. They share the time, so the whole answer stays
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
  const known = [result.best, ...result.alternatives];
  const direct = result.lockedConflict ? [] : findDirect(input, known, elapsedMs);
  return {
    result,
    direct,
    swaps: result.lockedConflict ? [] : findTrades(input, known, elapsedMs),
    withoutPromises: better ? relaxed : undefined,
  };
}
