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

type Titles = {
  /** What the pop-up is called, like "Ana’s skills". */
  title: string;
  /** How many there are, in words, like "12 skills". */
  count: string;
  /** Goes above the list and stays put while it scrolls, like a filter. */
  tools?: ReactNode;
};

/** A long list in a pop-up of its own. */
export const Popup = ({
  title,
  count,
  tools,
  trigger,
  children,
}: Titles & {
  /** The button that opens it. */
  trigger: ReactNode;
  children: ReactNode;
}) => (
  <Dialog>
    <DialogTrigger asChild>{trigger}</DialogTrigger>
    <DialogContent className="flex max-h-[80svh] flex-col gap-0 overflow-hidden p-0">
      <DialogHeader className="border-b p-6 pr-18">
        <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
        <DialogDescription aria-live="polite">{count}</DialogDescription>
        {tools}
      </DialogHeader>
      {/* Focusable, so it can be scrolled with the keyboard. */}
      <ul tabIndex={0} aria-label={title} className="min-h-0 overflow-y-auto py-2 -outline-offset-3">
        {children}
      </ul>
    </DialogContent>
  </Dialog>
);

/** Shows the first few of a long list. A button opens the whole list in a pop-up. */
export function ShowMore({
  children,
  most,
  title,
  count,
  tools,
  list = children,
  as: Wrap = "span",
  className,
}: Titles & {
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
        <Popup
          title={title}
          count={count}
          tools={tools}
          trigger={
            <button
              type="button"
              className="cursor-pointer rounded font-semibold whitespace-nowrap text-foreground underline underline-offset-4"
            >
              {extra} more
            </button>
          }
        >
          {list}
        </Popup>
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
export const Names = ({ names, ...popup }: Titles & { names: string[] }) => (
  <ShowMore most={8} list={nameRows(names)} {...popup}>
    {names.map((name, index) => (
      <span key={name + index}>
        {name}
        {index < names.length - 1 && ", "}
      </span>
    ))}
  </ShowMore>
);
