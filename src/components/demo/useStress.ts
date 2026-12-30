"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dayRange, days, DEMO_START } from "@/demo/data";
import { planRequest, type Session } from "@/demo/session";
import {
  caseInput,
  isWeak,
  rankTraining,
  rate,
  stressBase,
  stressCases,
  trainings,
  withTraining,
  type StressRating,
  type StressResult,
  type TrainingSuggestion,
} from "@/solver/stress";
import { createPool } from "@/worker/pool";

const CASE_LIMIT_MS = 1000;

export type StressRun = {
  /** The rota as it was when the test began. Weak spots are played on this copy. */
  session: Session;
  status: "running" | "done" | "cancelled";
  total: number;
  results: StressResult[];
  /** Starts once every case has a rating. */
  training?: { done: number; total: number; suggestions?: TrainingSuggestion[] };
};

/** Everything the test depends on. If any of it changes, old results are out of date. */
const rotaKey = ({ assignments, absences, volunteerDays, covers }: Session) =>
  JSON.stringify([assignments, absences, volunteerDays, covers]);

export function useStress(current: Session) {
  const pool = useRef<ReturnType<typeof createPool>>(undefined);
  const [run, setRun] = useState<StressRun>();

  useEffect(() => {
    const workers = createPool();
    pool.current = workers;
    return () => {
      workers.cancel();
      workers.close();
    };
  }, []);

  const start = useCallback((from: Session) => {
    const workers = pool.current;
    if (!workers) return;
    workers.cancel();
    const session = { ...from, incident: undefined };
    const base = stressBase({
      ...planRequest(session, DEMO_START).input,
      timeLimitMs: CASE_LIMIT_MS,
    });
    const cases = stressCases(base, days.map((key, day) => ({ key, ...dayRange(day) })));
    setRun({ session, status: cases.length > 0 ? "running" : "done", total: cases.length, results: [] });
    if (cases.length === 0) return;

    const results: StressResult[] = [];
    workers.solveAll(
      cases.map((item) => caseInput(base, item)),
      (index, result) => {
        const { best: repair, blockers } = result;
        results.push({ case: cases[index], rating: rate(result), repair, blockers });
        setRun((run) => run && { ...run, results: [...results] });
      },
      () => tryTraining(results.filter(isWeak)),
    );

    function tryTraining(weak: StressResult[]) {
      const options = trainings(base);
      const after: StressRating[][] = options.map(() => []);
      const total = options.length * weak.length;
      let done = 0;
      setRun((run) => run && { ...run, training: { done, total } });
      workers!.solveAll(
        options.flatMap((option) => {
          const trained = withTraining(base, option);
          return weak.map((item) => caseInput(trained, item.case));
        }),
        (index, result) => {
          after[Math.floor(index / weak.length)][index % weak.length] = rate(result);
          done++;
          if (done % 10 === 0) setRun((run) => run && { ...run, training: { done, total } });
        },
        () =>
          setRun(
            (run) =>
              run && {
                ...run,
                status: "done",
                training: { done: total, total, suggestions: rankTraining(weak, options, after) },
              },
          ),
      );
    }
  }, []);

  const cancel = useCallback(() => {
    pool.current?.cancel();
    setRun((run) => run && { ...run, status: "cancelled" });
  }, []);

  return { run, start, cancel, stale: !!run && rotaKey(run.session) !== rotaKey(current) };
}
