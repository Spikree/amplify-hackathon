"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { DEMO_START } from "@/demo/data";
import { freshHistory, planRequest, reducer, type Action } from "@/demo/session";
import type { Answer, Ask } from "@/worker/solver.worker";

/** How long a shift stays red before the repair moves it. */
export const RED_MS = 900;

type WithoutTime<T> = T extends { at: number } ? Omit<T, "at"> : T;

export function useDemo() {
  const [history, dispatch] = useReducer(reducer, undefined, freshHistory);
  /** The first worker answers. The second is loaded and waiting, in case the first is still busy. */
  const workers = useRef<Worker[]>([]);
  const busy = useRef(false);
  const latest = useRef(0);
  const openedAt = useRef<number>(undefined);

  /** The demo's own clock: 6am on Monday, plus however long the page has been open. */
  const now = useCallback(() => {
    openedAt.current ??= performance.now();
    return DEMO_START + Math.round(performance.now() - openedAt.current);
  }, []);

  const startWorker = useCallback(() => {
    const solver = new Worker(new URL("../../worker/solver.worker.ts", import.meta.url), {
      type: "module",
    });
    solver.onmessage = ({ data }: MessageEvent<Answer>) => {
      if (data.id !== latest.current) return;
      busy.current = data.refining;
      dispatch({ type: "planned", plan: data.plan, refining: data.refining });
    };
    return solver;
  }, []);

  useEffect(() => {
    now();
    // Loaded with the page, so the demo works offline from here on.
    workers.current = [startWorker(), startWorker()];
    return () => {
      workers.current.forEach((worker) => worker.terminate());
      busy.current = false;
    };
  }, [now, startWorker]);

  const session = history.now;
  const planning = session.incident?.planning ?? false;
  const refining = session.incident?.refining ?? false;
  useEffect(() => {
    if (refining) return; // The same question is still being answered.
    const id = ++latest.current; // An answer to an older question is ignored.
    if (!planning) return;
    if (busy.current) {
      // Nobody needs the old answer now, so don't wait for it.
      workers.current.shift()?.terminate();
      workers.current.push(startWorker());
    }
    busy.current = true;
    workers.current[0]?.postMessage({ id, request: planRequest(session, now()) } satisfies Ask);
  }, [session, planning, refining, now, startWorker]);

  // Newly empty shifts turn red first, then move once there is a repair.
  const absent = session.incident?.absences.length ?? 0;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setShown(absent), absent > shown && !still ? RED_MS : 0);
    return () => clearTimeout(timer);
  }, [absent, shown]);

  const act = useCallback(
    (action: WithoutTime<Action>) => dispatch({ at: now(), ...action } as Action),
    [now],
  );

  return {
    session,
    canUndo: history.past.length > 0,
    settled: shown >= absent && session.incident?.plan !== undefined,
    act,
    now,
  };
}
