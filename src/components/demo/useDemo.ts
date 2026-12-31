"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { useRedFirst } from "@/components/repair/useRedFirst";
import { DEMO_START } from "@/demo/data";
import { freshHistory, reducer, solverInput, type Action } from "@/demo/session";
import { createSolver } from "@/worker/solver";

type WithoutTime<T> = T extends { at: number } ? Omit<T, "at"> : T;

export function useDemo() {
  const [history, dispatch] = useReducer(reducer, undefined, freshHistory);
  const solver = useRef<ReturnType<typeof createSolver>>(undefined);
  const openedAt = useRef<number>(undefined);

  /** The demo's own clock: 6am on Monday, plus however long the page has been open. */
  const now = useCallback(() => {
    openedAt.current ??= performance.now();
    return DEMO_START + Math.round(performance.now() - openedAt.current);
  }, []);

  useEffect(() => {
    now();
    // Loaded with the page, so the demo works offline from here on.
    const made = createSolver();
    solver.current = made;
    return made.close;
  }, [now]);

  const session = history.now;
  const planning = session.incident?.planning ?? false;
  const refining = session.incident?.refining ?? false;
  useEffect(() => {
    if (refining) return; // The same question is still being answered.
    if (!planning) return solver.current?.ignore();
    solver.current?.ask(solverInput(session, now()), (plan, refining) =>
      dispatch({ type: "planned", plan, refining }),
    );
  }, [session, planning, refining, now]);

  const redIsOver = useRedFirst(session.incident?.absences.length ?? 0);

  const act = useCallback(
    (action: WithoutTime<Action>) => dispatch({ at: now(), ...action } as Action),
    [now],
  );

  return {
    session,
    canUndo: history.past.length > 0,
    settled: redIsOver && session.incident?.plan !== undefined,
    act,
    now,
  };
}
