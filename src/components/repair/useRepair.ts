import { useEffect, useEffectEvent, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/app/App";
import { tryChange } from "@/components/team/useSave";
import { askedAbout, callList, chosenRepair, fits, indexOf, isIn, keyOf, type Arranging } from "@/repair/calls";
import { solverInput, withAnswer, type Answer, type OpenRepair, type Reply } from "@/repair/saved";
import { count } from "@/repair/words";
import type { RotaShift, RotaTeam } from "@/rota/week";
import type { SaveResult } from "@/server/save";
import type { Plan } from "@/solver/plan";
import { hasStarted, openings } from "@/solver/rules";
import type { Change, Id, Repair } from "@/solver/types";
import type { createSolver } from "@/worker/solver";
import type { Act } from "./RepairPanel";

/** What the solver last found, and what it was asked. */
type Found = { question: string; agreed: Change[]; plan: Plan; refining: boolean; chosen: number };

/**
 * Finds cover on a real rota. Everything people say is saved as it happens, so the page can be
 * closed, or another manager can carry on. The solver runs in the browser, and the server checks
 * everything again before it changes the rota.
 */
export function useRepair({
  team,
  shifts,
  repair,
  versions,
  now,
}: {
  team: RotaTeam;
  shifts: RotaShift[];
  repair: OpenRepair;
  versions: Record<string, number>;
  now: number;
}) {
  const { actions, router, createSolver: newSolver } = useApp();

  // ---------- What people have said ----------

  // Answers show straight away. If one can't be saved, it goes back to how it was.
  const [answers, showNow] = useOptimistic(repair.answers);
  const [, startSaving] = useTransition();
  function send(change: () => Promise<SaveResult>, next: (answers: Answer[]) => Answer[]) {
    startSaving(async () => {
      showNow(next);
      const result = await tryChange(change);
      if (result.ok) return;
      toast.error(result.message);
      router.refresh();
    });
  }

  // Coming back from a phone call, another manager might have carried on in the meantime.
  useEffect(() => {
    const onShow = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [router]);

  // ---------- Finding a repair ----------

  const input = useMemo(
    () => solverInput({ team, shifts, repair: { ...repair, answers }, now }),
    [team, shifts, repair, answers, now],
  );
  const agreed = input.lockedChanges;
  const byId = useMemo(() => new Map(shifts.map((shift) => [shift.id, shift])), [shifts]);
  const isLate = (shiftId: Id) => hasStarted(byId.get(shiftId) ?? { start: 0, end: 0 }, now);
  const opened = useMemo(() => openings(input).shiftIds, [input]);
  /** Everything the best repair depends on, apart from who has said yes. */
  const question = useMemo(() => {
    const { staff, shifts, assignments, absences, excludedStaffIds, lastResortIds } = input;
    return JSON.stringify([staff, shifts, assignments, absences, excludedStaffIds, lastResortIds, opened]);
  }, [input, opened]);

  const [found, setFound] = useState<Found>();
  const changes = (found && chosenRepair(found)?.changes) ?? [];
  /** A yes doesn't need a new repair, unless it's to something else or it was undone. */
  const stale =
    !found ||
    found.question !== question ||
    !found.agreed.every(fits(agreed)) ||
    !agreed.every((change) => isIn(found.agreed)(change) || fits(changes)(change)) ||
    changes.some((change) => isLate(change.shiftId) && !isIn(agreed)(change));

  /** Where this tab keeps the repair the manager picked, so a reload or a new search finds it again. */
  const picked = `picked ${repair.id}`;
  const solver = useRef<ReturnType<typeof createSolver>>(undefined);
  useEffect(() => {
    const made = newSolver();
    solver.current = made;
    return made.close;
  }, [newSolver]);
  const ask = useEffectEvent(() =>
    solver.current?.ask(input, (plan, refining) =>
      setFound({ question, agreed, plan, refining, chosen: indexOf(plan, sessionStorage.getItem(picked)) }),
    ),
  );
  const promises = JSON.stringify(agreed);
  useEffect(() => {
    if (stale) ask();
  }, [stale, question, promises]);

  const latest = new Map(answers.map(({ staffId, reply }) => [staffId, reply]));
  const arranging: Arranging = {
    plan: found?.plan,
    planning: stale,
    refining: found?.refining,
    chosen: found?.chosen ?? 0,
    agreed,
    noAnswer: [...latest].flatMap(([staffId, reply]) => (reply === "no_answer" ? staffId : [])),
  };
  const calls = callList(arranging, (id) => byId.get(id)?.start ?? 0);

  // ---------- What the manager does ----------

  /** Once the manager acts on a repair, a better one mustn't take its place. */
  function settle(chosen = found?.chosen ?? 0) {
    if (found?.refining && !stale) solver.current?.ignore();
    setFound((found) => found && { ...found, chosen, refining: false });
  }

  const [applying, startApplying] = useTransition();
  /** Sent again with the same id, so an answer that got lost can't change the rota twice. */
  const sent = useRef<{ repair: Repair; id: string }>(undefined);
  function apply(chosen: Repair, provenBest: boolean) {
    if (sent.current?.repair !== chosen) sent.current = { repair: chosen, id: crypto.randomUUID() };
    const { id } = sent.current;
    startApplying(async () => {
      const result = await tryChange(() =>
        actions.applyRepair({
          id,
          incidentId: repair.id,
          changes: chosen.changes.map(({ to, shiftId, givesUp, overLimits }) => ({ staffId: to, shiftId, givesUp, overLimits })),
          uncovered: chosen.uncoveredShiftIds,
          versions: Object.entries(versions).map(([week, version]) => ({ week, version })),
          provenBest,
        }),
      );
      if (!result.ok) {
        toast.error(result.message);
        return router.refresh();
      }
      const gaps = chosen.uncoveredShiftIds.length;
      toast.success(
        gaps
          ? `Rota changed, with ${count(gaps, "shift")} still open.`
          : chosen.changes.length
            ? "Rota changed. That’s all covered."
            : "All sorted.",
      );
    });
  }

  const act: Act = (action) => {
    if (action.type === "choose") {
      const pick = chosenRepair({ plan: found?.plan, chosen: action.index });
      if (pick && action.index) sessionStorage.setItem(picked, keyOf(pick));
      else sessionStorage.removeItem(picked);
      return settle(action.index);
    }
    settle();
    if (action.type === "reply") {
      const { staffId, reply } = action;
      const call = calls.find((call) => call.staffId === staffId);
      if (!call) return;
      const asked = askedAbout(call).map(({ shiftId, givesUp, overLimits }) => ({ shiftId, givesUp, overLimits }));
      // Without them, it's back to whatever is best now.
      if (reply !== "yes") sessionStorage.removeItem(picked);
      return send(
        () => actions.saveAnswer({ incidentId: repair.id, staffId, asked, reply }),
        (answers) => withAnswer(answers, staffId, asked, reply),
      );
    }
    if (action.type === "drop_promises") {
      sessionStorage.removeItem(picked);
      return send(
        () => actions.startAgain(repair.id),
        (answers) => answers.filter(({ reply }) => reply !== "yes"),
      );
    }
    const chosen = chosenRepair(arranging);
    if (chosen) apply(chosen, arranging.plan!.result.provenBest);
  };
  /** For when the wrong button was pressed. */
  const undoAnswer = (staffId: Id, reply: Reply) =>
    send(
      () => actions.takeBack({ incidentId: repair.id, staffId, reply }),
      (answers) => answers.filter((answer) => answer.staffId !== staffId || answer.reply !== reply),
    );

  return { arranging, calls, answers, opened, applying, act, undoAnswer };
}
