"use client";

import { CircleX, TriangleAlert } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { shiftWith, type Held, type Plan, type Spot, type Week } from "@/rota/edit";
import { DAY } from "@/rota/time";
import type { Slot } from "@/rota/week";
import type { Id } from "@/solver/types";

/**
 * Dragging, and carrying a name that was picked with a click. The team list and the chart only
 * say what each part of them is, with data attributes: person, team, lane, shift, place, at, tab
 * and chart. Everything that follows the pointer is here, so they never redraw while it moves.
 */

// ---------- Helpers ----------

export type Point = { x: number; y: number };

/** The pointer has to move this far before a click becomes a drag. */
const SLACK = 5;
/** How close to the side of a shift its end can be picked up. */
const END = 7;
/** How close to the edge of the screen things start to scroll. */
const EDGE = 64;
const TOP_BAR = 68;
/** The day names stay in view at the side of the chart. */
const DAY_NAMES = 112;

/** Wide screens show time across the page. Narrow ones show a list, where rows have no width. */
export const isWide = () => matchMedia("(width >= 64rem)").matches;

const find = (name: string, value: string | number) =>
  document.querySelector<HTMLElement>(`[data-${name}="${value}"]`);
const near = (element: EventTarget | null, name: string) =>
  (element as Element | null)?.closest<HTMLElement>(`[data-${name}]`) ?? null;
const holds = (box: Element, { x, y }: Point) => {
  const { left, right, top, bottom } = box.getBoundingClientRect();
  return x >= left && x <= right && y >= top && y <= bottom;
};

const timesOf = ({ dataset }: HTMLElement) => ({ from: Number(dataset.from), to: Number(dataset.to) });

/** The clock minutes at a point across a day. Close enough to stay still in a shaky hand. */
export function timeAt(lane: HTMLElement, x: number) {
  const { left, width } = lane.getBoundingClientRect();
  const { from, to } = timesOf(lane);
  const share = Math.max(0, Math.min((x - left) / width, 1));
  return Math.round((from + share * (to - from)) / 5) * 5;
}

/**
 * What someone picks up by pressing here, or null if it's only a click. While somebody is picked,
 * pressing a shift is always a click. A finger only picks up names, so the page still scrolls.
 */
export function pickUp(now: Week, event: PointerEvent<HTMLElement>, picked?: Id): Held | null {
  if (event.button || !event.isPrimary) return null;
  const { target, clientX: x, clientY: y } = event;
  const person = near(target, "person");
  if (person) return { kind: "person", staffId: person.dataset.person! };
  const lane = near(target, "lane");
  if (!lane || event.pointerType === "touch" || !isWide()) return null;
  const at = timeAt(lane, x);
  const block = near(target, "shift");
  if (!block) return { kind: "draw", day: Number(lane.dataset.lane), at, staffId: picked };
  if (picked) return null;

  const places = shiftWith(now, block.dataset.shift!);
  const { left, right } = block.getBoundingClientRect();
  if (x - left < END) return { kind: "end", places, end: "from" };
  if (right - x < END) return { kind: "end", places, end: "to" };
  // Not every browser says which part of a button was pressed, so look for the name there.
  const name = [...block.querySelectorAll<HTMLElement>("[data-place]")].find((tag) => holds(tag, { x, y }));
  const from = places.find(({ id }) => id === name?.dataset.place);
  if (from?.staffId) return { kind: "person", staffId: from.staffId, from };
  return { kind: "shift", places, grip: at - places[0].from };
}

/** Something picked up, with the pointer still held down. */
export type Drag = { held: Held; pointerId: number; touch: boolean; at: Point };

/** Starts a drag, if the pointer moves before it's let go. */
export function startDrag(event: PointerEvent<HTMLElement>, held: Held, onStart: (drag: Drag) => void) {
  const { currentTarget: frame, pointerId, pointerType, clientX, clientY } = event;
  const waiting = new AbortController();
  const { signal } = waiting;
  window.addEventListener(
    "pointermove",
    (move) => {
      const at = { x: move.clientX, y: move.clientY };
      // It was let go somewhere we couldn't see, like a right-click menu.
      if (!move.buttons) return waiting.abort();
      if (move.pointerId !== pointerId || Math.hypot(at.x - clientX, at.y - clientY) < SLACK) return;
      waiting.abort();
      // So letting go outside the window still counts.
      frame.setPointerCapture(pointerId);
      // Now, or a quick flick could be over before anything is listening for the end of it.
      flushSync(() => onStart({ held, pointerId, touch: pointerType === "touch", at }));
    },
    { signal },
  );
  window.addEventListener("pointerup", () => waiting.abort(), { signal });
  window.addEventListener("pointercancel", () => waiting.abort(), { signal });
}

/** What's under the pointer, and the box to mark. */
export type Found = { spot: Spot; box: HTMLElement };

function findSpot(held: Held, at: Point): Found | null {
  if (held.kind === "end" || held.kind === "draw") {
    // These stay on their own day, however far up or down the pointer goes.
    const day = held.kind === "end" ? held.places[0].day : held.day;
    const box = find("lane", day);
    return box && { spot: { on: "time", day, at: timeAt(box, at.x) }, box };
  }
  const under = document.elementFromPoint(at.x, at.y);
  const team = near(under, "team");
  if (team) return { spot: { on: "team" }, box: team };
  const shift = held.kind === "person" && near(under, "shift");
  if (shift) return { spot: { on: "shift", placeId: shift.dataset.shift! }, box: shift };
  const lane = near(under, "lane");
  if (!lane) return null;
  const day = Number(lane.dataset.lane);
  if (isWide()) return { spot: { on: "time", day, at: timeAt(lane, at.x) }, box: lane };
  const row = near(under, "at");
  return row && { spot: { on: "time", day, at: Number(row.dataset.at) }, box: row };
}

const theChart = () => document.querySelector<HTMLElement>("[data-chart]")!;

/** How far to scroll the page and the chart, if the pointer is near one of their edges. */
function pullAt({ x, y }: Point) {
  const team = document.querySelector("[data-team]")!;
  if (holds(team, { x, y })) return null;
  // On smaller screens, the team is along the bottom.
  const { top } = team.getBoundingClientRect();
  const floor = top > innerHeight / 2 ? Math.min(top, innerHeight) : innerHeight;
  const box = theChart().getBoundingClientRect();
  const pull = (past: number) => Math.max(0, Math.min(past, EDGE)) / 5;
  const down = pull(y - floor + EDGE) - pull(TOP_BAR + EDGE - y);
  const right =
    y > box.top && y < box.bottom
      ? pull(x - box.right + EDGE) - pull(box.left + DAY_NAMES + EDGE - x)
      : 0;
  return down || right ? { down, right } : null;
}

/** Keeps the tag beside the pointer, or above a finger, and on the screen. */
function moveTag(tag: HTMLElement, { x, y }: Point, touch: boolean) {
  const { offsetWidth: width, offsetHeight: height } = tag;
  const left = touch ? x - width / 2 : x + 16 + width > innerWidth ? x - width - 16 : x + 16;
  const top = touch ? y - height - 28 : y + 16 + height > innerHeight ? y - height - 8 : y + 16;
  tag.style.translate = `${Math.max(8, Math.min(left, innerWidth - width - 8))}px ${Math.max(8, top)}px`;
}

/** Letting go of the button also makes a click, which shouldn't do anything after a drag. */
function ignoreClick() {
  const ignoring = new AbortController();
  window.addEventListener("click", (event) => event.stopPropagation(), {
    capture: true,
    signal: ignoring.signal,
  });
  setTimeout(() => ignoring.abort(), 50);
}

// ---------- What it looks like ----------

/** Marks where something would go. */
export function Target({ plan: { where, refusal }, box }: { plan: Plan; box: HTMLElement }) {
  const across = (lane: Slot, slot: Slot) => {
    // After midnight is still on the lane of the day before.
    const share = (at: number) =>
      Math.max(0, Math.min(((slot.day - lane.day) * DAY + at - lane.from) / (lane.to - lane.from), 1)) * 100;
    return { left: `${share(slot.from)}%`, right: `${100 - share(slot.to)}%` };
  };
  const style =
    typeof where === "object" && box.dataset.lane
      ? across({ day: Number(box.dataset.lane), ...timesOf(box) }, where)
      : undefined;
  const Mark = box.tagName === "UL" ? "li" : "span";
  return createPortal(
    <Mark
      aria-hidden="true"
      style={style}
      className={`pointer-events-none absolute inset-0 z-10 rounded-xl border-2 ${
        refusal ? "border-destructive bg-destructive/20" : "border-foreground bg-foreground/10"
      }`}
    />,
    box,
  );
}

/**
 * Follows the pointer while something is held: says what letting go would do in a tag beside it,
 * and marks the place. Without `drag`, it's a name that was picked with a click.
 */
export function Carry({
  held,
  drag,
  children,
  planAt,
  onDrop,
  onDay,
  onStop,
}: {
  held: Held;
  drag?: Drag;
  /** What's being held, for the top of the tag. */
  children: ReactNode;
  planAt: (spot: Spot, copy: boolean) => Plan | null;
  /** Only for a drag. */
  onDrop: (found: Found, copy: boolean, at: Point) => void;
  /** Holding something over another day's button shows that day. */
  onDay: (day: number) => void;
  onStop: () => void;
}) {
  const tag = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<{ plan: Plan; box: HTMLElement } | null>(null);

  const look = useEffectEvent((found: Found | null, copy: boolean) => {
    const plan = found && planAt(found.spot, copy);
    setOver(plan && { plan, box: found.box });
  });
  const drop = useEffectEvent((at: Point, copy: boolean) => {
    const found = findSpot(held, at);
    onStop();
    if (found) onDrop(found, copy, at);
  });
  const stop = useEffectEvent(onStop);
  const showDay = useEffectEvent(onDay);

  useEffect(() => {
    // Nothing is known about a picked name's pointer until it moves.
    let at = drag?.at;
    let copy = false;
    let seen = "";
    let tab: string | undefined;
    let dayTimer: ReturnType<typeof setTimeout>;
    let nearEdgeSince = 0;
    let frame = 0;
    const soon = () => {
      frame ||= requestAnimationFrame(draw);
    };
    function draw() {
      frame = 0;
      if (!at || !tag.current) return;
      const day = near(document.elementFromPoint(at.x, at.y), "tab")?.dataset.tab;
      // A day's button has to stay still to be held over.
      const pull = drag && !day && pullAt(at);
      if (pull) {
        // Only passing by doesn't count, or lifting a name off the bottom would move the page.
        nearEdgeSince ||= performance.now();
        if (performance.now() - nearEdgeSince > 300) {
          scrollBy({ top: pull.down, behavior: "instant" });
          theChart().scrollBy({ left: pull.right, behavior: "instant" });
        }
        soon();
      } else nearEdgeSince = 0;
      const found = findSpot(held, at);
      const now = JSON.stringify([found?.spot, copy]);
      if (now !== seen) look(found, copy);
      seen = now;
      // A picked name only has a tag over the week, so the rest of the page can be used.
      if (drag || (found && found.spot.on !== "team")) moveTag(tag.current, at, drag?.touch ?? false);
      else tag.current.style.translate = "";
      if (drag && day !== tab) {
        clearTimeout(dayTimer);
        if (day) dayTimer = setTimeout(() => showDay(Number(day)), 350);
      }
      tab = day;
    }

    const listening = new AbortController();
    const { signal } = listening;
    // Option copies on a Mac, and Ctrl does on Windows.
    const copies = (event: MouseEvent | KeyboardEvent) => event.altKey || event.ctrlKey;
    const isOurs = (event: globalThis.PointerEvent) =>
      drag ? event.pointerId === drag.pointerId : event.pointerType === "mouse";
    window.addEventListener(
      "pointermove",
      (event) => {
        if (!isOurs(event)) return;
        if (drag && !event.buttons) return stop();
        at = { x: event.clientX, y: event.clientY };
        copy = copies(event);
        soon();
      },
      { signal },
    );
    for (const key of ["keydown", "keyup"] as const)
      window.addEventListener(
        key,
        (event) => {
          if (key === "keydown" && event.key === "Escape") return stop();
          copy = copies(event);
          soon();
        },
        { signal },
      );
    window.addEventListener("scroll", soon, { signal, capture: true, passive: true });
    if (drag) {
      soon();
      window.addEventListener(
        "pointerup",
        (event) => {
          if (!isOurs(event)) return;
          ignoreClick();
          drop({ x: event.clientX, y: event.clientY }, copies(event));
        },
        { signal },
      );
      window.addEventListener("pointercancel", (event) => isOurs(event) && stop(), { signal });
    }
    return () => {
      listening.abort();
      clearTimeout(dayTimer);
      cancelAnimationFrame(frame);
    };
  }, [drag, held]);

  const { words, refusal, warnings } = over?.plan ?? {};
  return (
    <>
      {over && <Target {...over} />}
      <div
        ref={tag}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 z-50 grid w-max max-w-72 gap-0.5 rounded-2xl bg-primary px-3 py-2.5 text-sm text-primary-foreground shadow-window [translate:-100vw]"
      >
        {children}
        {words && <p>{words}</p>}
        {refusal && (
          <p className="flex gap-1.5 font-semibold">
            <CircleX className="size-4.5 shrink-0 fill-destructive" /> {refusal}
          </p>
        )}
        {!refusal &&
          warnings?.map((warning) => (
            <p key={warning} className="flex gap-1.5 font-semibold">
              <TriangleAlert className="size-4.5 shrink-0 fill-shift-yellow text-foreground" /> {warning}
            </p>
          ))}
      </div>
    </>
  );
}
