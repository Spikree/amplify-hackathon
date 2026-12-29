import Link from "next/link";
import type { ReactNode } from "react";
import { Mark } from "@/components/Mark";

const focusOnArrival = (heading: HTMLHeadingElement | null) => heading?.focus();

/**
 * The shared frame for every login screen. The panel is the logo writ large:
 * the stripes mean nobody is here, and a shift slides in to cover them.
 */
export function AuthScreen({
  title,
  intro,
  shift,
  arrived = false,
  children,
}: {
  title: string;
  intro: ReactNode;
  shift: { who: string; job: string };
  /** True when this replaces a form, so screen readers move to the new heading. */
  arrived?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[calc(var(--edge)+32rem)_minmax(0,1fr)]">
      <div className="flex flex-col px-(--edge) pb-14 pt-5 lg:pr-20 lg:pt-7">
        <header>
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 font-display text-xl sm:text-2xl"
          >
            <Mark className="size-8 sm:size-9" />
            Sam’s Out
          </Link>
        </header>
        <main className="m-auto w-full max-w-[27rem] py-8 lg:mx-0">
          <h1
            key={title}
            ref={arrived ? focusOnArrival : undefined}
            tabIndex={arrived ? -1 : undefined}
            className="font-display text-[clamp(2rem,9vw,2.75rem)] leading-[1.05] tracking-[-0.01em] text-balance outline-none"
          >
            {title}
          </h1>
          <p className="pt-3 text-xl text-pretty">{intro}</p>
          {children}
        </main>
      </div>

      <div
        aria-hidden="true"
        className="apron-stripe relative hidden overflow-hidden [--stripe:22px] lg:block"
      >
        <div className="auth-shift absolute left-0 top-[36%] w-[82%] rounded-r-2xl bg-apron py-3 pr-3">
          <div className="rounded-r-xl bg-board-yellow px-8 py-7">
            <p className="truncate font-display text-4xl leading-tight xl:text-5xl">{shift.who}</p>
            <p className="pt-1 text-xl font-semibold">{shift.job}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
