import { solveCase } from "@/solver/stress";
import type { SolveInput, SolveResult } from "@/solver/types";

export type Job = { id: number; input: SolveInput };
export type Done = { id: number; result: SolveResult };

/** Solves one case at a time, so progress can be counted and the page stays free. */
self.onmessage = ({ data: { id, input } }: MessageEvent<Job>) => {
  const begun = performance.now();
  self.postMessage({ id, result: solveCase(input, () => performance.now() - begun) } satisfies Done);
};
