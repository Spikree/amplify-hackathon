import { Button } from "@/components/ui/button";
import { dayOf } from "@/demo/data";
import { personById, shiftById, type Session } from "@/demo/session";
import { gapTitle, shiftName, skillGained, voice } from "@/demo/words";
import { count, whyNobody } from "@/repair/words";
import { list } from "@/rota/week";
import { overlaps } from "@/solver/rules";
import { isWeak, type StressResult } from "@/solver/stress";
import { RatingMark } from "./RatingMark";
import type { StressRun } from "./useStress";

const MOST_SUGGESTIONS = 3;

export function StressPanel({
  run,
  stale,
  onCancel,
  onAgain,
  onPlay,
}: {
  run: StressRun;
  stale: boolean;
  onCancel: () => void;
  onAgain: () => void;
  onPlay: (result: StressResult) => void;
}) {
  const { status, total, results, training } = run;
  const of = (rating: StressResult["rating"]) => results.filter((r) => r.rating === rating);
  const weak = [...of("breaks"), ...of("fragile")];
  const ordered = weak.toSorted(
    (a, b) =>
      Number(b.rating === "breaks") - Number(a.rating === "breaks") ||
      firstShift(run.session, a) - firstShift(run.session, b) ||
      (a.case.staffId < b.case.staffId ? -1 : 1),
  );
  const unknown = of("unknown").length;
  const rated = results.length === total;

  return (
    <div className="flex flex-col gap-7">
      <div>
        <h2 className="text-heading">
          {!rated && status === "running"
            ? "Testing the week"
            : weak.length > 0
              ? count(weak.length, "weak spot")
              : "No weak spots found"}
        </h2>
        <p className="pt-1 text-muted-foreground">
          {rated
            ? `We tried each person being out on each day they work. That’s ${count(total, "test")}.`
            : `${results.length} of ${count(total, "test")} done.`}
        </p>
        {status === "cancelled" && (
          <p className="pt-2 font-semibold">You stopped this test, so the results aren’t complete.</p>
        )}
        {unknown > 0 && (
          <p className="pt-2">{count(unknown, "test")} ran out of time, so we don’t know about those.</p>
        )}
        {stale && (
          <p className="mt-3 rounded-2xl bg-shift-yellow/25 p-4">
            The rota has changed since this test, so these results are out of date.
          </p>
        )}
        {status === "running" ? (
          <div className="pt-3">
            <progress
              aria-label="Test progress"
              value={rated ? (training?.done ?? 0) : results.length}
              max={(rated ? training?.total : total) || 1}
              className="h-2 w-full accent-foreground"
            />
            <Button variant="secondary" onClick={onCancel} className="mt-3">
              Cancel
            </Button>
          </div>
        ) : (
          (stale || status === "cancelled") && (
            <Button variant="secondary" onClick={onAgain} className="mt-3">
              Test again
            </Button>
          )
        )}
      </div>

      {training && weak.length > 0 && (
        <section aria-labelledby="training-title">
          <h3 id="training-title" className="font-semibold">
            Training that would help
          </h3>
          {training.suggestions ? (
            training.suggestions.length > 0 ? (
              <>
                <ul className="mt-2 rounded-2xl bg-background px-4 py-1">
                  {training.suggestions.slice(0, MOST_SUGGESTIONS).map((option) => (
                    <li
                      key={`${option.staffId}-${option.skillId}`}
                      className="border-b py-3 leading-snug last:border-b-0"
                    >
                      <strong className="block font-semibold">
                        {skillGained(personById(option.staffId).name, option.skillId)}
                      </strong>
                      <span className="text-muted-foreground">
                        {option.weakSpotsRemoved > 0
                          ? `Clears ${option.weakSpotsRemoved} of ${count(weak.length, "weak spot")}`
                          : `Fills ${count(option.breaksRemoved, "gap")}, with more than one call each`}
                        {option.unknown > 0 && `. ${count(option.unknown, "test")} ran out of time`}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="pt-3 text-sm text-muted-foreground">
                  In this simulation, one change at a time. It’s not a promise, or a judgement of
                  anyone.
                </p>
              </>
            ) : (
              <p className="pt-1">No single new skill would clear any of these.</p>
            )
          ) : (
            <p className="pt-1">
              {status === "cancelled" ? "Not finished." : "Trying each new skill on each person."}
            </p>
          )}
        </section>
      )}

      {ordered.length > 0 && (
        <section aria-labelledby="weak-title">
          <h3 id="weak-title" className="font-semibold">
            The weak spots
          </h3>
          <p className="text-muted-foreground">Tap one to see what would happen.</p>
          <ul className="mt-3 rounded-2xl bg-background py-1">
            {ordered.map((result) => (
              <li
                key={`${result.case.staffId}-${result.case.dayKey}`}
                className="mx-4 border-b last:border-b-0"
              >
                <button
                  type="button"
                  onClick={() => onPlay(result)}
                  className="flex w-full cursor-pointer items-start gap-3 rounded-lg py-3 text-left leading-snug underline-offset-4 hover:underline"
                >
                  <RatingMark rating={result.rating} />
                  <span>
                    <strong className="block font-semibold">{gapTitle(run.session, result)}</strong>
                    <span className="text-sm text-muted-foreground">
                      If {personById(result.case.staffId).name}’s out
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** When the first shift that would open up starts, so the list runs through the week in order. */
const firstShift = ({ assignments }: Session, { case: test }: StressResult) =>
  Math.min(
    ...assignments
      .filter(({ staffId }) => staffId === test.staffId)
      .map(({ shiftId }) => shiftById(shiftId))
      .filter((shift) => overlaps(shift, test.absence))
      .map(({ start }) => start),
  );

/** One test, played on the chart. Nothing here changes the real rota. */
export function StressCaseDetail({
  run,
  result,
  settled,
  onBack,
}: {
  run: StressRun;
  result: StressResult;
  settled: boolean;
  onBack: () => void;
}) {
  const { repair, blockers, rating } = result;
  const { name } = personById(result.case.staffId);
  const people = [...new Set(repair.changes.map(({ to }) => personById(to).name))];
  return (
    <div className="flex flex-col gap-4">
      <Button variant="secondary" onClick={onBack} className="self-start">
        Back to results
      </Button>
      <div>
        <h2 tabIndex={-1} ref={focusOnce} className="text-heading outline-none">
          {isWeak(result) || rating === "unknown"
            ? gapTitle(run.session, result)
            : `If ${name}’s out, one call fixes it`}
        </h2>
        <p className="pt-1 text-muted-foreground">This is only a test. The real rota hasn’t changed.</p>
      </div>
      {settled && people.length > 0 && (
        <p>
          You’d need a yes from {list(people)}.{" "}
          {rating === "fragile" && "If one of them says no, you’d need another plan."}
          {rating === "unknown" && "There may be a better way, but the test ran out of time."}
        </p>
      )}
      {settled &&
        repair.uncoveredShiftIds
          .toSorted((a, b) => shiftById(a).start - shiftById(b).start)
          .map((shiftId) => (
            <div key={shiftId}>
              <h3 className="font-semibold">Why nobody can take {shiftName(shiftId)}</h3>
              <dl className="mt-2 rounded-2xl bg-background px-4 py-1">
                {whyNobody(voice, blockers, shiftId).map(({ why, names }) => (
                  <div key={why} className="border-b py-3 leading-snug last:border-b-0">
                    <dt className="font-semibold">{why}</dt>
                    <dd className="text-muted-foreground">{list(names)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
    </div>
  );
}

/** Moves keyboard and screen-reader users to what they just opened. */
const focusOnce = (heading: HTMLHeadingElement | null) => heading?.focus({ preventScroll: true });

export const dayOfCase = ({ case: { absence } }: StressResult) => dayOf(absence.start);
