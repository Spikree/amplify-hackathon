import { plan, type Plan } from "@/solver/plan";
import type { SolveInput } from "@/solver/types";

export type Ask = { id: number; input: SolveInput };
/** `refining` means this repair can be used now, and one more answer will follow. */
export type Answer = { id: number; plan: Plan; refining: boolean };

/** Long enough for most repairs, and short enough that nobody is kept waiting. */
const QUICK_MS = 1000;

self.onmessage = ({ data: { id, input } }: MessageEvent<Ask>) => {
  const answer = (timeLimitMs: number) => {
    const begun = performance.now();
    return plan({ ...input, timeLimitMs }, () => performance.now() - begun);
  };
  const quick = answer(Math.min(QUICK_MS, input.timeLimitMs));
  const refining = !quick.result.provenBest;
  self.postMessage({ id, plan: quick, refining } satisfies Answer);
  if (refining)
    self.postMessage({
      id,
      plan: answer(input.timeLimitMs),
      refining: false,
    } satisfies Answer);
};
