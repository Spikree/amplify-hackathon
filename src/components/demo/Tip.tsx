import { Lightbulb, X } from "lucide-react";
import type { ReactNode } from "react";
import { closeTip } from "@/demo/store";

/** Something to try on each page. tests/demo.test.ts checks that they're still true. */
const tips = {
  overview: (
    <>
      Imagine Sam rings: they can’t come in. Press <b>Someone’s out</b> and see who could cover.
    </>
  ),
  rota: (
    <>
      Press <b>Someone’s out</b>. Alex on Monday is quick to cover, and Sam on Wednesday is harder. Or test the whole
      week for <b>weak spots</b>.
    </>
  ),
  cover: <>Nobody is really being rung. Press what each person might say, and try a no.</>,
  next: <>Next week isn’t finished yet. The line above the rota says what’s wrong with it.</>,
  staff: (
    <>
      Press someone to change their details, or to get a <b>Staff link</b> that shows them their own shifts.
    </>
  ),
  skills: (
    <>
      Only Ash has Baking, so nobody could cover for them. Give it to someone else on the <b>Staff</b> page, then test
      the rota for <b>weak spots</b>.
    </>
  ),
  managers: <>You’re Nadia. Managers all see the same rota, and any of them can change it.</>,
  settings: <>Try 14 hours of rest between shifts, then look at the rota again.</>,
} satisfies Record<string, ReactNode>;
export type TipName = keyof typeof tips;

/** The demo talking, so it's dark like the strip at the top, and not like the app. */
export const Tip = ({ name, closed }: { name?: TipName; closed: string[] }) =>
  name &&
  !closed.includes(name) && (
    <aside
      aria-label="Tip"
      className="on-ink -mt-3 mb-7 flex w-fit items-start gap-3 rounded-2xl py-1.5 pr-1.5 pl-4 leading-snug sm:-mt-7 sm:mb-8"
    >
      <Lightbulb className="mt-2 size-5 shrink-0 text-shift-yellow" />
      <p className="min-w-0 py-2 text-pretty">{tips[name]}</p>
      <button
        type="button"
        aria-label="Close tip"
        onClick={() => closeTip(name)}
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-accent"
      >
        <X className="size-4" />
      </button>
    </aside>
  );
