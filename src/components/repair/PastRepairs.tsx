import { ChevronDown } from "lucide-react";
import { ShowMore } from "@/components/team/ShowMore";
import { Tray } from "@/components/Tray";
import type { PastRepair } from "@/repair/saved";
import { resultWords, stepWords } from "@/repair/team";
import { clock, dayAt, dayNames, minutesInto, rangeWords, weekdayOf } from "@/rota/time";
import { list } from "@/rota/week";
import type { Id } from "@/solver/types";

/** "Mon 10:32am" */
function timeWords(at: number, zone: string) {
  const day = dayAt(at, zone);
  return `${dayNames[weekdayOf(day)].slice(0, 3)} ${clock(minutesInto(day, at, zone))}`;
}

/** Every time someone was out lately: how it ended, and what happened on the way. */
export function PastRepairs({
  past,
  nameOf,
  zone,
}: {
  past: PastRepair[];
  nameOf: (staffId: Id | null) => string;
  zone: string;
}) {
  const title = "When someone was out";
  return (
    <Tray title={title}>
      <ul className="py-1.5">
        <ShowMore most={5} title={title} count={`The last ${past.length} times`} as="li" className="block px-5 py-3">
          {past.map((repair) => (
            <li key={repair.id}>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-start gap-3 px-5 py-3 leading-snug -outline-offset-3 transition-colors hover:bg-accent [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold wrap-anywhere">
                      {list([...new Set(repair.out.map(({ staffId }) => nameOf(staffId)))])}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      {[...new Set(repair.out.map(({ range }) => rangeWords(range, zone)))].join("; ")}
                    </span>
                    <span className="block text-sm">{resultWords(repair)}</span>
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                  />
                </summary>
                <ol className="px-5 pb-3 text-sm leading-snug">
                  {repair.steps.map((step, i) => (
                    <li key={i} className="flex gap-3 border-t py-1.5">
                      <time
                        dateTime={new Date(step.at).toISOString()}
                        className="w-22 shrink-0 text-muted-foreground tabular-nums"
                      >
                        {timeWords(step.at, zone)}
                      </time>
                      <span className="min-w-0 wrap-anywhere">{stepWords(step, repair, nameOf)}</span>
                    </li>
                  ))}
                </ol>
              </details>
            </li>
          ))}
        </ShowMore>
      </ul>
    </Tray>
  );
}
