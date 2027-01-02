import type { SolveInput, SolveResult } from "@/solver/types";
import type { Done, Job } from "./stress.worker";

/** Only made once a worker is free for it. All of a big team's at once would fill the memory. */
export type MakeInput = () => SolveInput;

/** Enough to be quick, while always leaving one core for the page. */
const MOST_WORKERS = 4;

/** A few workers sharing a queue of cases. They load with the page, so runs work offline. */
export function createPool() {
  const size = Math.max(1, Math.min(MOST_WORKERS, (navigator.hardwareConcurrency || 2) - 1));
  let nextId = 0;
  let queue: { id: number; input: MakeInput }[] = [];
  let waiting = new Map<number, (result: SolveResult) => void>();
  const idle: Worker[] = [];
  const workers = Array.from({ length: size }, () => {
    const worker = new Worker(new URL("./stress.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Done>) => {
      const finish = waiting.get(data.id); // Missing if that run was cancelled.
      waiting.delete(data.id);
      idle.push(worker);
      feed();
      finish?.(data.result);
    };
    idle.push(worker);
    return worker;
  });

  function feed() {
    while (idle.length > 0 && queue.length > 0) {
      const { id, input } = queue.shift()!;
      idle.pop()!.postMessage({ id, input: input() } satisfies Job);
    }
  }

  return {
    /** Solves every input, in any order. After `cancel`, `onEach` and `onAll` are never called. */
    solveAll(
      inputs: MakeInput[],
      onEach: (index: number, result: SolveResult) => void,
      onAll: () => void,
    ) {
      let left = inputs.length;
      if (left === 0) return onAll();
      inputs.forEach((input, index) => {
        const id = nextId++;
        waiting.set(id, (result) => {
          onEach(index, result);
          if (--left === 0) onAll();
        });
        queue.push({ id, input });
      });
      feed();
    },
    /** A worker already on a case finishes it, but its answer is ignored. */
    cancel() {
      queue = [];
      waiting = new Map();
    },
    close: () => workers.forEach((worker) => worker.terminate()),
  };
}
