import { solve } from "./solve";
import type { SolveInput, SolveResult } from "./types";

export type Plan = {
  result: SolveResult;
  /** A better repair that means dropping something already agreed. The manager decides. */
  withoutPromises?: SolveResult;
};

/** Works out the next repair to offer, after any mix of yes, no and no answer. */
export function plan(input: SolveInput, elapsedMs: () => number): Plan {
  // A second search may be needed. They share the time, so the whole answer stays within the limit.
  const timeLimitMs = input.timeLimitMs / (input.lockedChanges.length > 0 ? 2 : 1);
  const attempt = (lockedChanges: SolveInput["lockedChanges"]) => {
    const begun = elapsedMs();
    return solve({ ...input, lockedChanges, timeLimitMs }, () => elapsedMs() - begun);
  };

  const result = attempt(input.lockedChanges);
  const complete = !result.lockedConflict && result.best.score.uncovered === 0;
  if (complete || input.lockedChanges.length === 0) return { result };
  const relaxed = attempt([]);
  const better =
    result.lockedConflict || relaxed.best.score.uncovered < result.best.score.uncovered;
  return { result, withoutPromises: better ? relaxed : undefined };
}
