"use client";

import { useEffect, useRef, useState } from "react";
import { dayOf, dayRange, days, DEMO_START, examples } from "@/demo/data";
import {
  chosenRepair,
  personById,
  playCase,
  shiftById,
  shiftsLeft,
  type Absence,
  type Session,
} from "@/demo/session";
import type { StressResult } from "@/solver/stress";
import { clock, count, duration, list, logLine } from "@/demo/words";
import type { Id } from "@/solver/types";
import { OutDialog } from "./OutDialog";
import { RepairPanel } from "./RepairPanel";
import { dayOfCase, StressCaseDetail, StressPanel } from "./StressPanel";
import { RED_MS, useDemo } from "./useDemo";
import { useStress } from "./useStress";
import { ratingKey, WeekGrid } from "./WeekGrid";

const tool =
  "min-h-11 cursor-pointer rounded-lg border-2 border-apron px-4 text-base font-bold transition-colors hover:bg-white aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/** On small screens, jumps from the chart to the panel below it. */
const panelLink =
  "sticky bottom-3 mt-3 z-20 flex min-h-14 items-center justify-center rounded-lg bg-apron px-5 text-lg font-bold text-white shadow-board [--focus:#fff] xl:hidden";

export function Demo() {
  const { session, canUndo, settled, act, now } = useDemo();
  const [day, setDay] = useState(0);
  const [picked, setPicked] = useState<{ staffId: Id; shiftId?: Id; at: number }>();
  const chaosTurn = useRef(0);
  const { incident } = session;
  const stress = useStress(session);
  const [testing, setTesting] = useState(false);
  const [playing, setPlaying] = useState<{ result: StressResult; settled: boolean }>();
  const chart = useRef<HTMLElement>(null);

  // A test plays like the real thing: the shift turns red, then the repair moves in.
  useEffect(() => {
    if (!playing || playing.settled) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setPlaying({ ...playing, settled: true }), still ? 0 : RED_MS);
    return () => clearTimeout(timer);
  }, [playing]);

  function openTest() {
    setTesting(true);
    setPlaying(undefined);
    if (!stress.run) stress.start(session);
  }

  function play(result: StressResult) {
    setPlaying({ result, settled: false });
    setDay(dayOfCase(result));
    // On a phone the results sit below the chart, so go back up to watch it.
    if (chart.current && chart.current.getBoundingClientRect().top < 0)
      chart.current.scrollIntoView();
  }

  function markOut(absences: Absence[]) {
    setDay(Math.max(0, dayOf(absences[0].range.start)));
    act({ type: "out", absences });
  }

  function causeChaos() {
    // Starts on the day being shown, and moves on if fewer than three people are left to lose.
    for (let i = 0; i < days.length; i++) {
      const chaosDay = (day + i) % days.length;
      const working = session.assignments
        .map(({ staffId }) => staffId)
        .filter((id, at, all) => all.indexOf(id) === at)
        .filter((id) => shiftsLeft(session, id, now()).some(({ start }) => dayOf(start) === chaosDay));
      if (working.length < 3) continue;
      const turn = chaosTurn.current++;
      markOut(
        [0, 1, 2].map((n) => ({
          staffId: working[(turn + n) % working.length],
          range: dayRange(chaosDay),
        })),
      );
      return;
    }
  }

  if (testing && stress.run) {
    const { run } = stress;
    return (
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_23rem] xl:items-start">
        <div className="min-w-0">
          <div className="pb-4">
            <button type="button" onClick={() => setTesting(false)} className={tool}>
              Back to the rota
            </button>
          </div>
          <section
            ref={chart}
            aria-label="Stress test of this week’s rota"
            className="scroll-mt-4 rounded-xl border border-apron/15 bg-white p-3 shadow-board sm:p-5"
          >
            <WeekGrid
              session={playing ? playCase(run.session, playing.result) : run.session}
              settled={playing?.settled ?? false}
              day={day}
              onDay={setDay}
              onPick={(staffId, shiftId) => {
                const on = shiftId && dayOf(shiftById(shiftId).start);
                const result = run.results.find(
                  (r) => r.case.staffId === staffId && dayOfCase(r) === on,
                );
                if (result) play(result);
              }}
              ratings={
                new Map(run.results.map((r) => [ratingKey(r.case.staffId, dayOfCase(r)), r.rating]))
              }
            />
          </section>
          <a href="#results" className={panelLink}>
            {playing ? "See what this means" : "See the weak spots"}
          </a>
        </div>
        <section
          id="results"
          aria-label="Stress test results"
          className="scroll-mt-4 rounded-xl border border-apron/15 bg-steel p-5 shadow-board"
        >
          <p role="status" className="sr-only">
            {run.status === "running" ? "Testing the week" : "Test finished"}
          </p>
          {playing ? (
            <StressCaseDetail
              key={`${playing.result.case.staffId}-${playing.result.case.dayKey}`}
              run={run}
              result={playing.result}
              settled={playing.settled}
              onBack={() => setPlaying(undefined)}
            />
          ) : (
            <StressPanel
              run={run}
              stale={stress.stale}
              onCancel={stress.cancel}
              onAgain={() => stress.start(session)}
              onPlay={play}
            />
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_23rem] xl:items-start">
      <div className="min-w-0">
        <div className="flex flex-wrap gap-2 pb-4">
          <button
            type="button"
            onClick={causeChaos}
            className="min-h-11 cursor-pointer rounded-lg bg-board-red px-5 text-base font-bold text-white transition-colors hover:bg-board-red-deep"
          >
            Cause chaos
          </button>
          <button
            type="button"
            aria-disabled={!canUndo}
            onClick={() => canUndo && act({ type: "undo" })}
            className={tool}
          >
            Undo
          </button>
          <button
            type="button"
            aria-disabled={!canUndo}
            onClick={() => canUndo && act({ type: "reset" })}
            className={tool}
          >
            Reset
          </button>
          <button type="button" onClick={openTest} className={`${tool} sm:ml-auto`}>
            Find weak spots
          </button>
        </div>
        <section
          aria-label="This week’s rota"
          className="rounded-xl border border-apron/15 bg-white p-3 shadow-board sm:p-5"
        >
          <WeekGrid
            session={session}
            settled={settled}
            day={day}
            onDay={setDay}
            onPick={(staffId, shiftId) => setPicked({ staffId, shiftId, at: now() })}
          />
        </section>
        {incident && settled && (
        <a
          href="#repair"
          className={panelLink}
        >
          {repairLink(session)}
        </a>
      )}
      </div>

      <div className="flex flex-col gap-6">
        <section
          id="repair"
          aria-label="Repair"
          className="scroll-mt-4 rounded-xl border border-apron/15 bg-steel p-5 shadow-board"
        >
          <p role="status" className="sr-only">
            {statusLine(session, settled)}
          </p>
          {incident && settled ? (
            <RepairPanel incident={incident} act={act} />
          ) : incident ? (
            <>
              <p className="font-display text-2xl">
                {list([...new Set(incident.absences.map(({ staffId }) => personById(staffId).name))])}{" "}
                can’t come in.
              </p>
              <p className="pt-2">Working out who can cover.</p>
            </>
          ) : (
            <Idle session={session} onTry={(staffId, on) => markOut([{ staffId, range: dayRange(on) }])} />
          )}
        </section>

        {session.log.length > 0 && (
          <section aria-labelledby="log-title" className="px-1">
            <h2 id="log-title" className="font-bold">
              What’s happened
            </h2>
            <ol className="pt-2 text-base leading-snug">
              {session.log.toReversed().map((entry, i) => (
                <li
                  key={session.log.length - i}
                  className="flex gap-3 border-t border-apron/20 py-1.5"
                >
                  <time className="tabular-nums text-apron-soft">{clock(entry.at)}</time>
                  {logLine(entry)}
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>

      {picked && (
        <OutDialog
          key={`${picked.staffId}-${picked.shiftId}`}
          session={session}
          staffId={picked.staffId}
          shiftId={picked.shiftId}
          now={picked.at}
          onOut={(absence) => {
            const [first] = shiftsLeft(session, picked.staffId, DEMO_START).filter(
              ({ start }) => start >= absence.range.start,
            );
            markOut([absence]);
            if (first) setDay(dayOf(first.start));
          }}
          onVolunteer={(on) => act({ type: "volunteer", staffId: picked.staffId, day: on })}
          onClose={() => setPicked(undefined)}
        />
      )}
    </div>
  );
}

function repairLink({ incident }: Session) {
  const people = incident && chosenRepair(incident)?.score.peopleChanged;
  return people ? `See who to call (${people})` : "See why nobody can cover";
}

function statusLine({ incident, log }: Session, settled: boolean) {
  if (!incident) return log.at(-1) ? logLine(log.at(-1)!) : "";
  const repair = settled ? chosenRepair(incident) : undefined;
  if (!repair) return "Working out a repair";
  const { peopleChanged, uncovered } = repair.score;
  return `${count(peopleChanged, "person", "people")} to call. ${
    uncovered > 0 ? `${count(uncovered, "shift")} still open.` : "Every shift covered."
  }`;
}

function Idle({
  session,
  onTry,
}: {
  session: Session;
  onTry: (staffId: Id, day: number) => void;
}) {
  const last = session.log.findLast((entry) => entry.kind === "applied");
  return (
    <>
      <h2 className="font-display text-2xl leading-tight">
        {!last
          ? "Who can’t come in?"
          : last.uncovered > 0
            ? `${count(last.uncovered, "shift")} still open`
            : `Covered in ${duration(last.took)}`}
      </h2>
      <p className="pt-1">
        {last ? "Break something else, or try one of these." : "Tap a name, or try one of these."}
      </p>
      <ul className="pt-4">
        {examples.map(({ label, shows, staffId, day }) => {
          const possible = shiftsLeft(session, staffId, DEMO_START).some(
            ({ start }) => dayOf(start) === day,
          );
          return (
            possible && (
              <li key={label} className="border-t border-apron/20">
                <button
                  type="button"
                  onClick={() => onTry(staffId, day)}
                  className="w-full cursor-pointer py-3 text-left leading-snug underline-offset-4 hover:underline"
                >
                  <strong className="block">{label}</strong>
                  <span className="text-base text-apron-soft">{shows}</span>
                </button>
              </li>
            )
          );
        })}
      </ul>
    </>
  );
}
