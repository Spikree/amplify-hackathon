import type { ReactNode } from "react";

/** A page with one thing to say, such as an invite or an error. */
export const Message = ({
  title,
  text,
  children,
}: {
  title: string;
  text: ReactNode;
  children?: ReactNode;
}) => (
  <div className="mx-auto max-w-[34rem] py-10 text-center sm:py-24">
    <h1 className="text-title text-balance wrap-anywhere">{title}</h1>
    <p className="pt-4 text-lg text-balance text-muted-foreground">{text}</p>
    <div className="flex flex-wrap justify-center gap-2 pt-8">{children}</div>
  </div>
);
