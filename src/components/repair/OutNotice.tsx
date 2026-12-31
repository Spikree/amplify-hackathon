import type { ReactNode } from "react";

/** Says cover is needed, wherever the calls aren't on show, with a way to get back to them. */
export const OutNotice = ({ title, children, button }: { title: string; children: ReactNode; button: ReactNode }) => (
  <section
    aria-label="Finding cover"
    className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-3xl bg-shift-yellow/25 py-3 pr-3 pl-5"
  >
    <div className="min-w-0 flex-1 basis-60 leading-snug">
      <h2 className="font-semibold wrap-anywhere">{title}</h2>
      {children}
    </div>
    {button}
  </section>
);
