"use client";

import { CalendarPlus, CircleCheck, Copy, TriangleAlert, UserRoundSearch } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/app/App";
import { Problem } from "@/components/team/parts";
import { Popup } from "@/components/team/ShowMore";
import { useSave } from "@/components/team/useSave";
import { Button } from "@/components/ui/button";
import type { Problem as RotaProblem } from "@/rota/week";

/** One line above the week. On a wide screen it never changes height, so the week stays still while it's changed. */
const Line = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <section
    aria-label="Needs attention"
    className={`flex min-h-16 items-center gap-3 rounded-3xl bg-muted py-2 pr-3 pl-5 leading-snug ${className}`}
  >
    {children}
  </section>
);

const Warning = () => <TriangleAlert className="size-5 shrink-0 fill-shift-yellow" strokeWidth={1.75} />;

/** The most urgent thing to look at, with the rest in a pop-up. */
export function Attention({
  problems,
  onFix,
  coverFor,
}: {
  problems: RotaProblem[];
  onFix: (problem: RotaProblem) => void;
  /** Finds someone who can work then. Nothing comes back if that wouldn't fix it. */
  coverFor: (problem: RotaProblem) => (() => void) | undefined;
}) {
  if (!problems.length)
    return (
      <Line>
        <CircleCheck className="size-5 shrink-0 text-shift-green" />
        Every shift is filled, and nothing breaks a rule.
      </Line>
    );
  const [first] = problems;
  const fixable = ({ shiftId, gap }: RotaProblem) => Boolean(shiftId || gap);
  const words = <span className="line-clamp-2 min-w-0 flex-1 wrap-anywhere lg:line-clamp-1">{first.text}</span>;
  const findCover = coverFor(first);
  return (
    // A phone has no room for the words beside two buttons.
    <Line className={findCover ? "max-sm:flex-wrap max-sm:py-3 max-sm:*:data-words:basis-[calc(100%-2rem)]" : ""}>
      <Warning />
      {fixable(first) ? (
        <button
          type="button"
          data-words
          onClick={() => onFix(first)}
          className="flex min-w-0 flex-1 cursor-pointer rounded text-left font-semibold underline-offset-4 hover:underline"
        >
          {words}
        </button>
      ) : (
        words
      )}
      {findCover && (
        <Button size="sm" onClick={findCover}>
          <UserRoundSearch /> Find cover
        </Button>
      )}
      {problems.length > 1 && (
        <Popup
          title="Needs attention"
          count={`${problems.length} things to look at`}
          trigger={
            <Button size="sm" variant="secondary">
              See all {problems.length}
            </Button>
          }
        >
          {problems.map((problem) => {
            const row = "flex min-w-0 flex-1 gap-3 py-3 pl-6 text-left leading-snug";
            const findCover = coverFor(problem);
            const contents = (
              <>
                <Warning />
                <span className="min-w-0 wrap-anywhere">{problem.text}</span>
              </>
            );
            return (
              <li key={problem.text} className="flex items-center gap-3 pr-6 transition-colors has-[>button:hover]:bg-accent">
                {fixable(problem) ? (
                  <button
                    type="button"
                    onClick={() => onFix(problem)}
                    className={`${row} cursor-pointer -outline-offset-3`}
                  >
                    {contents}
                  </button>
                ) : (
                  <p className={row}>{contents}</p>
                )}
                {findCover && (
                  <Button size="sm" variant="secondary" aria-label={`Find cover: ${problem.text}`} onClick={findCover}>
                    Find cover
                  </Button>
                )}
              </li>
            );
          })}
        </Popup>
      )}
    </Line>
  );
}

/** Takes the same place when the week is empty. */
export function NothingYet({ week, canCopy }: { week: string; canCopy: boolean }) {
  const { actions } = useApp();
  const { busy, problem, save } = useSave();
  return (
    <Line>
      <CalendarPlus className="size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p>
          <strong className="font-semibold">Nothing planned yet.</strong>{" "}
          <span className="max-sm:hidden">
            {canCopy ? "Start with last week’s shifts, or add new ones." : "Put someone on a day to start."}
          </span>
        </p>
        <Problem>{problem}</Problem>
      </div>
      {canCopy && (
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            save(
              () => actions.copyLastWeek(week),
              ({ shifts, empty }) =>
                toast.success(
                  `Copied ${shifts} ${shifts === 1 ? "shift" : "shifts"}.${
                    empty ? ` ${empty} ${empty === 1 ? "needs" : "need"} someone.` : ""
                  }`,
                ),
            )
          }
        >
          <Copy /> {busy ? "Copying…" : "Copy last week"}
        </Button>
      )}
    </Line>
  );
}
