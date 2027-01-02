import { Names } from "@/components/team/ShowMore";
import { count, together, whyNobody, type Voice } from "@/repair/words";
import { list } from "@/rota/week";
import type { Blocker, Id } from "@/solver/types";

/** What's in the way for each person. Shifts that nobody can take for the same reasons are only explained once. */
export function WhyNobody({
  voice,
  shiftIds,
  blockers,
  title,
}: {
  voice: Voice;
  /** The shifts that stay empty. */
  shiftIds: Id[];
  blockers: Blocker[];
  title: (shifts: string) => string;
}) {
  const gaps = together(
    voice,
    shiftIds.map((shiftId) => ({ shiftId, reasons: whyNobody(voice, blockers, shiftId) })),
    ({ shiftId }) => shiftId,
    ({ reasons }) => JSON.stringify(reasons),
  );
  return gaps.map((same) => (
    <div key={same[0].shiftId}>
      <h3 className="font-semibold wrap-anywhere">
        {title(list(voice.shiftNames(same.map(({ shiftId }) => shiftId))))}
      </h3>
      <ul className="mt-2 rounded-2xl bg-background px-4 py-1 leading-snug wrap-anywhere empty:hidden">
        {same[0].reasons.map(({ why, names }) => (
          <li key={why} className="border-b py-2.5 last:border-b-0">
            <strong className="font-semibold">{why}</strong>
            {names.length > 0 && ": "}
            <Names names={names} title={why} count={count(names.length, "person", "people")} />
          </li>
        ))}
      </ul>
    </div>
  ));
}
