import { StressCaseDetail, StressPanel } from "@/components/stress/StressPanel";
import { dayOf } from "@/demo/data";
import { personById, shiftById, type Session } from "@/demo/session";
import { gapTitle, skillGained, voice } from "@/demo/words";
import { count } from "@/repair/words";
import { overlaps } from "@/solver/rules";
import { isWeak, type StressResult } from "@/solver/stress";
import type { StressRun } from "./useStress";

/** The demo's own words for what the tests found. */
export function StressResults({
  run: { session, status, total, results, training },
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
  const weak = results
    .filter(isWeak)
    .sort(
      (a, b) =>
        Number(b.rating === "breaks") - Number(a.rating === "breaks") ||
        firstShift(session, a) - firstShift(session, b) ||
        (a.case.staffId < b.case.staffId ? -1 : 1),
    );
  return (
    <StressPanel
      status={status}
      done={results.length}
      total={total}
      tried="We tried each person being out on each day they work."
      unknown={results.filter(({ rating }) => rating === "unknown").length}
      stale={stale}
      training={
        training && {
          progress: training.done / (training.total || 1),
          options: training.suggestions?.map(({ staffId, skillId, weakSpotsRemoved, breaksRemoved, unknown }) => ({
            key: `${staffId}-${skillId}`,
            title: skillGained(personById(staffId).name, skillId),
            note: `${
              weakSpotsRemoved > 0
                ? `Clears ${weakSpotsRemoved} of ${count(weak.length, "weak spot")}`
                : `Fills ${count(breaksRemoved, "gap")}, with more than one call each`
            }${unknown > 0 ? `. ${count(unknown, "test")} ran out of time` : ""}`,
          })),
        }
      }
      spots={weak.map((result) => ({
        key: `${result.case.staffId}-${result.case.dayKey}`,
        rating: result.rating,
        title: gapTitle(session, result),
        about: `If ${personById(result.case.staffId).name}’s out`,
        onShow: () => onPlay(result),
      }))}
      onCancel={onCancel}
      onAgain={onAgain}
    />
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

/** One test, played on the demo's chart. */
export const StressCase = ({
  session,
  result,
  settled,
  onBack,
}: {
  session: Session;
  result: StressResult;
  settled: boolean;
  onBack: () => void;
}) => (
  <StressCaseDetail
    title={
      result.rating === "safe"
        ? `If ${personById(result.case.staffId).name}’s out, one call fixes it`
        : gapTitle(session, result)
    }
    result={result}
    voice={voice}
    settled={settled}
    onBack={onBack}
  />
);

export const dayOfCase = ({ case: { absence } }: StressResult) => dayOf(absence.start);
