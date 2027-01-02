import type { ReactNode } from "react";
import { WhyNobody } from "@/components/repair/WhyNobody";
import { ShowMore } from "@/components/team/ShowMore";
import { Button } from "@/components/ui/button";
import { count, type Voice } from "@/repair/words";
import { list } from "@/rota/week";
import type { StressRating, StressResult } from "@/solver/stress";
import { RatingMark } from "./RatingMark";

/** What the tests found, in a panel beside the week. It's the same for the demo and a real rota. */

/** How many to list before the rest go in a pop-up. */
const MOST_SPOTS = 12;
const MOST_TRAINING = 3;

export type Status = "running" | "done" | "cancelled";

export function StressPanel({
  status,
  done,
  total,
  tried,
  note,
  unknown,
  stale = false,
  training,
  spots,
  onCancel,
  onAgain,
}: {
  status: Status;
  /** How many tests have finished. */
  done: number;
  total: number;
  /** What was tried, as a sentence. */
  tried: string;
  /** Anything else to know about these results. */
  note?: string;
  /** How many tests ran out of time. */
  unknown: number;
  /** The rota has changed since. */
  stale?: boolean;
  /** Left out until every test has finished. */
  training?: {
    /** How far it has got, from 0 to 1. */
    progress?: number;
    /** The most useful first. Missing until they've all been tried. */
    options?: { key: string; title: string; note: ReactNode }[];
  };
  /** The worst first. */
  spots: { key: string; rating: StressRating; title: string; about: string; onShow: () => void }[];
  onCancel: () => void;
  onAgain: () => void;
}) {
  const finished = done === total;
  const rows = spots.map(({ key, rating, title, about, onShow }) => (
    <li key={key} className="mx-4 border-b last:border-b-0">
      <button
        type="button"
        onClick={onShow}
        className="flex w-full cursor-pointer items-start gap-3 rounded-lg py-3 text-left leading-snug underline-offset-4 hover:underline"
      >
        <RatingMark rating={rating} />
        <span className="min-w-0 wrap-anywhere">
          <strong className="block font-semibold">{title}</strong>
          <span className="text-sm text-muted-foreground">{about}</span>
        </span>
      </button>
    </li>
  ));

  return (
    <div className="flex flex-col gap-7">
      <div>
        <h2 className="text-heading">
          {!finished && status === "running"
            ? "Testing the week"
            : spots.length > 0
              ? count(spots.length, "weak spot")
              : "No weak spots found"}
        </h2>
        <p className="pt-1 text-muted-foreground">
          {finished ? `${tried} That’s ${count(total, "test")}.` : `${done} of ${count(total, "test")} done.`}
        </p>
        {status === "cancelled" && (
          <p className="pt-2 font-semibold">You stopped this test, so the results aren’t complete.</p>
        )}
        {unknown > 0 && <p className="pt-2">{count(unknown, "test")} ran out of time, so we don’t know about those.</p>}
        {note && <p className="pt-2">{note}</p>}
        {stale && (
          <p className="mt-3 rounded-2xl bg-shift-yellow/25 p-4">
            The rota has changed since this test, so these results are out of date.
          </p>
        )}
        {status === "running" ? (
          <div className="pt-3">
            <progress
              aria-label="Test progress"
              value={finished ? (training?.progress ?? 0) : done / total}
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

      {training && spots.length > 0 && (
        <section aria-labelledby="training-title">
          <h3 id="training-title" className="font-semibold">
            Training that would help
          </h3>
          {!training.options ? (
            <p className="pt-1">
              {status === "cancelled" ? "Not finished." : "Trying each new skill on each person."}
            </p>
          ) : training.options.length === 0 ? (
            <p className="pt-1">No single new skill would clear any of these.</p>
          ) : (
            <>
              <ul className="mt-2 rounded-2xl bg-background px-4 py-1">
                {training.options.slice(0, MOST_TRAINING).map(({ key, title, note }) => (
                  <li key={key} className="border-b py-3 leading-snug wrap-anywhere last:border-b-0">
                    <strong className="block font-semibold">{title}</strong>
                    <span className="text-muted-foreground">{note}</span>
                  </li>
                ))}
              </ul>
              <p className="pt-3 text-sm text-muted-foreground">
                In this simulation, one change at a time. It’s not a promise, or a judgement of anyone.
              </p>
            </>
          )}
        </section>
      )}

      {spots.length > 0 && (
        <section aria-labelledby="weak-title">
          <h3 id="weak-title" className="font-semibold">
            The weak spots
          </h3>
          <p className="text-muted-foreground">Open one to see what would happen.</p>
          <ul className="mt-3 rounded-2xl bg-background py-1">
            <ShowMore
              most={MOST_SPOTS}
              title="The weak spots"
              count={count(spots.length, "weak spot")}
              as="li"
              className="mx-4 block py-3"
            >
              {rows}
            </ShowMore>
          </ul>
        </section>
      )}
    </div>
  );
}

/** One test, while it's on the chart. Nothing here changes the real rota. */
export function StressCaseDetail({
  title,
  result: { rating, repair, blockers },
  voice,
  settled,
  notes = [],
  onBack,
}: {
  title: string;
  result: StressResult;
  voice: Voice;
  /** The chart has moved on from what went wrong to what fixes it. */
  settled: boolean;
  /** Anything else worth knowing about it. */
  notes?: string[];
  onBack: () => void;
}) {
  const people = [...new Set(repair.changes.map(({ to }) => voice.nameOf(to)))];
  return (
    <div className="flex flex-col gap-4">
      <Button variant="secondary" onClick={onBack} className="self-start">
        Back to results
      </Button>
      <div>
        <h2 tabIndex={-1} ref={focusOnce} className="text-heading wrap-anywhere outline-none">
          {title}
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
      {settled && notes.map((note) => <p key={note}>{note}</p>)}
      {settled && (
        <WhyNobody
          voice={voice}
          shiftIds={repair.uncoveredShiftIds}
          blockers={blockers}
          title={(shifts) => `Why nobody can take ${shifts}`}
        />
      )}
    </div>
  );
}

/** Moves keyboard and screen-reader users to what they just opened. */
const focusOnce = (heading: HTMLHeadingElement | null) => heading?.focus({ preventScroll: true });
