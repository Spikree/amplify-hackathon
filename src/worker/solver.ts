import type { Plan } from "@/solver/plan";
import type { SolveInput } from "@/solver/types";
import type { Answer, Ask } from "./solver.worker";

/** `refining` means the plan can be used now, and one more answer will follow. */
type OnAnswer = (plan: Plan, refining: boolean) => void;

/**
 * Answers the latest question, away from the page so it never freezes. A second worker is loaded
 * and waiting, in case the first is still busy with a question nobody needs any more.
 */
export function createSolver() {
  let onAnswer: OnAnswer;
  let latest = 0;
  let busy = false;
  const start = () => {
    const worker = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data: { id, plan, refining } }: MessageEvent<Answer>) => {
      if (id !== latest) return;
      busy = refining;
      onAnswer(plan, refining);
    };
    return worker;
  };
  const workers = [start(), start()];
  return {
    ask(input: SolveInput, then: OnAnswer) {
      onAnswer = then;
      if (busy) {
        workers.shift()?.terminate();
        workers.push(start());
      }
      busy = true;
      workers[0].postMessage({ id: ++latest, input } satisfies Ask);
    },
    /** From now on, an answer to the last question would come too late. */
    ignore: () => void latest++,
    close: () => workers.forEach((worker) => worker.terminate()),
  };
}
