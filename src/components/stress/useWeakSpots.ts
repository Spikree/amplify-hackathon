import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/app/App";
import { inputFor, testsFor, weekToTest, type TestResult, type TestWeek } from "@/repair/weakSpots";
import { resultOf } from "@/solver/stress";
import type { Status } from "./StressPanel";

/** The most time one test can take. Only the hardest ones for a big team come close. */
const TEST_LIMIT_MS = 3000;
/** Hundreds of tests can finish in a second, so the page only catches up this often. */
const SHOW_EVERY_MS = 150;

type Run = { rota: TestWeek; round: number; status: Status; results: TestResult[] };

/**
 * Tests a saved week, away from the page so it never freezes. It starts straight away, and again if
 * the rota changes. The results are only ever on this page: nothing is sent or saved.
 */
export function useWeakSpots(saved: TestWeek) {
  const { createPool } = useApp();
  const rota = useMemo(() => weekToTest(saved), [saved]);
  const tests = useMemo(() => testsFor(rota), [rota]);
  const [round, setRound] = useState(1);
  const [last, setLast] = useState<Run>();
  const stop = useRef<() => void>(undefined);

  useEffect(() => {
    const pool = createPool();
    const results: TestResult[] = [];
    let soon: ReturnType<typeof setTimeout> | undefined;
    function show(status: Status) {
      clearTimeout(soon);
      soon = undefined;
      setLast({ rota, round, status, results: [...results] });
    }
    pool.solveAll(
      tests.map((test) => () => ({ ...inputFor(rota, test), timeLimitMs: TEST_LIMIT_MS })),
      (index, found) => {
        results.push(resultOf(tests[index], rota.shifts, found));
        soon ??= setTimeout(show, SHOW_EVERY_MS, "running");
      },
      () => show("done"),
    );
    stop.current = () => {
      pool.cancel();
      show("cancelled");
    };
    return () => {
      clearTimeout(soon);
      pool.cancel();
      pool.close();
    };
  }, [createPool, rota, tests, round]);

  const isNow = last?.rota === rota && last.round === round;
  return {
    rota,
    total: tests.length,
    status: isNow ? last.status : ("running" as const),
    results: isNow ? last.results : [],
    cancel: () => stop.current?.(),
    again: () => setRound(round + 1),
  };
}
