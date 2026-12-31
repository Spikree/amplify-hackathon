"use client";

import type { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type Popup = {
  /** What the pop-up is called, like "Ana’s skills". */
  title: string;
  /** How many there are, in words, like "12 skills". */
  count: string;
};

/** Shows the first few of a long list. A button opens the whole list in a pop-up. */
export function ShowMore({
  children,
  most,
  title,
  count,
  list = children,
  as: Wrap = "span",
  className,
}: Popup & {
  children: ReactNode[];
  most: number;
  /** The rows in the pop-up, if they look different there. */
  list?: ReactNode;
  /** Use "li" inside a list. */
  as?: "span" | "li";
  className?: string;
}) {
  const extra = children.length - most;
  // A button that hides only one thing would take up as much room as the thing itself.
  if (extra < 2) return children;
  return (
    <>
      {children.slice(0, most)}
      <Wrap className={className}>
        <Dialog>
          <DialogTrigger className="cursor-pointer rounded font-semibold whitespace-nowrap text-foreground underline underline-offset-4">
            {extra} more
          </DialogTrigger>
          <DialogContent className="flex max-h-[80svh] flex-col gap-0 overflow-hidden p-0">
            <DialogHeader className="border-b p-6 pr-18">
              <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
              <DialogDescription>{count}</DialogDescription>
            </DialogHeader>
            {/* Focusable, so it can be scrolled with the keyboard. */}
            <ul tabIndex={0} aria-label={title} className="min-h-0 overflow-y-auto py-2 -outline-offset-3">
              {list}
            </ul>
          </DialogContent>
        </Dialog>
      </Wrap>
    </>
  );
}

/** Rows for the pop-up, one name on each. */
export const nameRows = (names: string[]) =>
  names.map((name, index) => (
    <li key={name + index} className="px-6 py-2 wrap-anywhere">
      {name}
    </li>
  ));

/** The same, for names in a sentence. */
export const Names = ({ names, ...popup }: Popup & { names: string[] }) => (
  <ShowMore most={8} list={nameRows(names)} {...popup}>
    {names.map((name, index) => (
      <span key={name + index}>
        {name}
        {index < names.length - 1 && ", "}
      </span>
    ))}
  </ShowMore>
);
