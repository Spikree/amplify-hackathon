import type { ReactNode } from "react";

/** A week with a panel beside it, and words above it that say what the chart shows. */
export const WeekAndPanel = ({
  words,
  label,
  panel,
  panelFirst = false,
  children,
}: {
  words: ReactNode;
  /** What the panel is, for anyone who can't see it. */
  label: string;
  panel: ReactNode;
  /** A narrow screen starts with the panel. Otherwise it goes between the words and the week. */
  panelFirst?: boolean;
  /** The week. */
  children: ReactNode;
}) => (
  <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_23rem] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-x-6">
    <div className="px-1 pb-2">{words}</div>
    <section
      aria-label={label}
      className={`flex min-w-0 flex-col gap-6 rounded-3xl bg-muted p-5 sm:p-6 xl:sticky xl:top-21 xl:row-span-2 xl:max-h-[calc(100svh-6.5rem)] xl:overflow-y-auto ${
        panelFirst ? "max-xl:order-first max-xl:mb-4" : ""
      }`}
    >
      {panel}
    </section>
    {children}
  </div>
);
