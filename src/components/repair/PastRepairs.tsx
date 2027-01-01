import { Tray } from "@/components/Tray";
import type { PastRepair } from "@/repair/saved";
import { aboutWords, resultWords, stepWords } from "@/repair/team";
import { clock, dayAt, dayNames, minutesInto, rangeWords, weekdayOf } from "@/rota/time";
import type { Id } from "@/solver/types";
import { PastList } from "./PastList";

/** "Mon 10:32am" */
function timeWords(at: number, zone: string) {
  const day = dayAt(at, zone);
  return `${dayNames[weekdayOf(day)].slice(0, 3)} ${clock(minutesInto(day, at, zone))}`;
}

/** Every time cover was needed lately: how it ended, and what happened on the way. */
export function PastRepairs({
  past,
  nameOf,
  zone,
}: {
  past: PastRepair[];
  nameOf: (staffId: Id | null) => string;
  zone: string;
}) {
  const title = "When you needed cover";
  return (
    <Tray title={title}>
      <PastList
        title={title}
        past={past.map((repair) => ({
          id: repair.id,
          openedAt: repair.openedAt,
          about: aboutWords(repair, nameOf),
          when: [...new Set(repair.out.map(({ range }) => rangeWords(range, zone)))].join("; "),
          result: resultWords(repair),
          steps: repair.steps.map((step) => ({
            at: new Date(step.at).toISOString(),
            time: timeWords(step.at, zone),
            text: stepWords(step, repair, nameOf),
          })),
        }))}
      />
    </Tray>
  );
}
