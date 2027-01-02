"use client";

import { useEffect, useRef, useState } from "react";
import { RepairPanel } from "@/components/repair/RepairPanel";
import { RED_MS } from "@/components/repair/useRedFirst";
import { Button } from "@/components/ui/button";
import { dayOf, dayRange, days, DEMO_START, examples } from "@/demo/data";
import {
  callsFor,
  comesOff,
  personById,
  playCase,
  shiftById,
  shiftsLeft,
  type Absence,
  type Session,
} from "@/demo/session";
import { clock, logLine, voice } from "@/demo/words";
import { chosenRepair } from "@/repair/calls";
import { count, duration, fixWords } from "@/repair/words";
import { list } from "@/rota/week";
import type { StressResult } from "@/solver/stress";
import type { Id } from "@/solver/types";
import { OutDialog } from "./OutDialog";
import { dayOfCase, StressCase, StressResults } from "./StressResults";
import { useDemo } from "./useDemo";
import { useStress } from "./useStress";
import { ratingKey, WeekGrid } from "./WeekGrid";

/** The rota sits in a white window on a grey tray. */
const tray = "rounded-3xl bg-muted p-2";
const chartWindow = "rounded-2xl bg-background p-3 sm:p-6";
const sidePanel = "scroll-mt-24 rounded-3xl bg-muted p-5 sm:p-6";

/** On small screens, jumps from the chart to the panel below it. */
const panelLink =
  "sticky bottom-3 z-20 mt-3 flex h-13 items-center justify-center rounded-full bg-primary px-5 font-semibold text-primary-foreground shadow-window xl:hidden";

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
            <Button variant="secondary" onClick={() => setTesting(false)}>
              Back to the rota
            </Button>
          </div>
          <section
            ref={chart}
            aria-label="Stress test of this week’s rota"
            className={`scroll-mt-20 ${tray}`}
          >
            <div className={chartWindow}>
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
            </div>
          </section>
          <a href="#results" className={panelLink}>
            {playing ? "See what this means" : "See the weak spots"}
          </a>
        </div>
        <section id="results" aria-label="Stress test results" className={sidePanel}>
          <p role="status" className="sr-only">
            {run.status === "running" ? "Testing the week" : "Test finished"}
          </p>
          {playing ? (
            <StressCase
              key={`${playing.result.case.staffId}-${playing.result.case.dayKey}`}
              session={run.session}
              result={playing.result}
              settled={playing.settled}
              onBack={() => setPlaying(undefined)}
            />
          ) : (
            <StressResults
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
          <Button onClick={causeChaos}>Cause chaos</Button>
          <Button
            variant="secondary"
            aria-disabled={!canUndo}
            onClick={() => canUndo && act({ type: "undo" })}
          >
            Undo
          </Button>
          <Button
            variant="secondary"
            aria-disabled={!canUndo}
            onClick={() => canUndo && act({ type: "reset" })}
          >
            Reset
          </Button>
          <Button variant="secondary" onClick={openTest} className="sm:ml-auto">
            Find weak spots
          </Button>
        </div>
        <section aria-label="This week’s rota" className={tray}>
          <div className={chartWindow}>
            <WeekGrid
              session={session}
              settled={settled}
              day={day}
              onDay={setDay}
              onPick={(staffId, shiftId) => setPicked({ staffId, shiftId, at: now() })}
            />
          </div>
        </section>
        {incident && settled && (
          <a href="#repair" className={panelLink}>
            {repairLink(session)}
          </a>
        )}
      </div>

      <div className="flex flex-col gap-6">
        <section id="repair" aria-label="Repair" className={sidePanel}>
          <p role="status" className="sr-only">
            {statusLine(session, settled)}
          </p>
          {incident && settled ? (
            <RepairPanel
              arranging={incident}
              calls={callsFor(incident)}
              voice={voice}
              contactOf={(id) => ({
                phone: personById(id).phone,
                email: null,
                canAsk: true,
                isOut: incident.absences.some(({ staffId }) => staffId === id),
              })}
              comesOff={(shiftId) => comesOff(session, shiftId)}
              act={act}
            />
          ) : incident ? (
            <>
              <p className="text-heading">
                {list([...new Set(incident.absences.map(({ staffId }) => personById(staffId).name))])}{" "}
                can’t come in.
              </p>
              <p className="pt-2 text-muted-foreground">Working out who can cover.</p>
            </>
          ) : (
            <Idle session={session} onTry={(staffId, on) => markOut([{ staffId, range: dayRange(on) }])} />
          )}
        </section>

        {session.log.length > 0 && (
          <section aria-labelledby="log-title" className="px-5 sm:px-6">
            <h2 id="log-title" className="font-semibold">
              What’s happened
            </h2>
            <ol className="pt-2 leading-snug">
              {session.log.toReversed().map((entry, i) => (
                <li
                  key={session.log.length - i}
                  className="flex gap-3 border-t py-2"
                >
                  <time className="text-muted-foreground tabular-nums">{clock(entry.at)}</time>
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
  return fixWords(repair);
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
      <h2 className="text-heading">
        {!last
          ? "Who can’t come in?"
          : last.uncovered > 0
            ? `${count(last.uncovered, "shift")} still open`
            : `Covered in ${duration(last.took)}`}
      </h2>
      <p className="pt-1 text-muted-foreground">
        {last ? "Break something else, or try one of these." : "Tap a name, or try one of these."}
      </p>
      <ul className="grid gap-2 pt-4">
        {examples.map(({ label, shows, staffId, day }) => {
          const possible = shiftsLeft(session, staffId, DEMO_START).some(
            ({ start }) => dayOf(start) === day,
          );
          return (
            possible && (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => onTry(staffId, day)}
                  className="w-full cursor-pointer rounded-2xl bg-background px-4 py-3 text-left leading-snug transition-shadow hover:shadow-window"
                >
                  <strong className="block font-semibold">{label}</strong>
                  <span className="text-muted-foreground">{shows}</span>
                </button>
              </li>
            )
          );
        })}
      </ul>
    </>
  );
}
