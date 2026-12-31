"use client";

import { CircleX, TriangleAlert } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { shiftWith, type Held, type Plan, type Spot, type Week } from "@/rota/edit";
import { DAY } from "@/rota/time";
import type { Slot } from "@/rota/week";
import type { Id } from "@/solver/types";

/**
 * Dragging, and carrying a name that was picked with a click. The team list and the chart only
 * say what each part of them is, with data attributes: person, team, lane, block, shift, place,
 * end, tab and chart. Everything that follows the pointer is here, so they never redraw while it
 * moves.
 */

// ---------- Helpers ----------

export type Point = { x: number; y: number };

/** The pointer has to move this far before a click becomes a drag. */
const SLACK = 5;
/** A finger picks up a shift by holding it for this many milliseconds, within this many pixels. */
const HOLD = 300;
const STILL = 10;
/** How close to the end of a shift a mouse can pick that end up. */
const END = 7;
/** How close to the edge of the screen things start to scroll. */
const EDGE = 64;
const TOP_BAR = 68;
/** The day names stay in view at the side of the chart. */
const DAY_NAMES = 112;

/** Wide screens show the week, with time across it. Narrow ones show a day, with time down it. */
const isWide = () => matchMedia("(width >= 64rem)").matches;

/** Fingers and pens scroll the page, so they can't pick up whatever they touch like a mouse can. */
export const isFinger = ({ pointerType }: { pointerType: string }) => pointerType !== "mouse";

const find = (name: string, value: string | number) =>
  document.querySelector<HTMLElement>(`[data-${name}="${value}"]`);
const near = (element: EventTarget | null, name: string) =>
  (element as Element | null)?.closest<HTMLElement>(`[data-${name}]`) ?? null;
const holds = (box: Element, { x, y }: Point) => {
  const { left, right, top, bottom } = box.getBoundingClientRect();
  return x >= left && x <= right && y >= top && y <= bottom;
};

const timesOf = ({ dataset }: HTMLElement) => ({ from: Number(dataset.from), to: Number(dataset.to) });
const within = (low: number, value: number, high: number) => Math.max(low, Math.min(value, high));

/** The clock minutes level with a point, on the chart or off it. Steady enough for a shaky hand. */
function minutesAt(lane: HTMLElement, { x, y }: Point) {
  const { left, top, width, height } = lane.getBoundingClientRect();
  const { from, to } = timesOf(lane);
  const share = isWide() ? (x - left) / width : (y - top) / height;
  return Math.round((from + share * (to - from)) / 5) * 5;
}

/**
 * The closest time on a day to a point. With `grip`, the pointer is that far past what it's
 * holding, which can still go all the way to either end of the day.
 */
export function timeAt(lane: HTMLElement, point: Point, grip = 0) {
  const { from, to } = timesOf(lane);
  return within(from + grip, minutesAt(lane, point), to + grip);
}

/** The end of a shift that a mouse is on, if it's on one. */
function endAt(shift: HTMLElement, { x, y }: Point) {
  const { left, right, top, bottom } = shift.getBoundingClientRect();
  const [before, after] = isWide() ? [x - left, right - x] : [y - top, bottom - y];
  return before < END ? "from" : after < END ? "to" : undefined;
}

/**
 * What someone picks up by pressing here, or null if it's only a click. While somebody is picked,
 * pressing a shift is always a click. A finger can't draw a new shift, or take a name off one.
 */
export function pickUp(now: Week, event: PointerEvent<HTMLElement>, picked?: Id): Held | null {
  if (event.button || !event.isPrimary) return null;
  const { target } = event;
  const point = { x: event.clientX, y: event.clientY };
  const finger = isFinger(event);
  const person = near(target, "person");
  if (person) return { kind: "person", staffId: person.dataset.person! };
  const lane = near(target, "lane");
  if (!lane) return null;
  const at = minutesAt(lane, point);
  const shift = near(target, "block")?.querySelector<HTMLElement>("[data-shift]");
  if (!shift) return finger ? null : { kind: "draw", day: Number(lane.dataset.lane), at, staffId: picked };
  if (picked) return null;

  const places = shiftWith(now, shift.dataset.shift!);
  const end = finger ? (near(target, "end")?.dataset.end as "from" | "to" | undefined) : endAt(shift, point);
  if (end) return { kind: "end", places, end, grip: at - places[0][end] };
  // Not every browser says which part of a button was pressed, so look for the name there.
  const names = finger ? [] : [...shift.querySelectorAll<HTMLElement>("[data-place]")];
  const name = names.find((tag) => holds(tag, point));
  const from = places.find(({ id }) => id === name?.dataset.place);
  if (from?.staffId) return { kind: "person", staffId: from.staffId, from };
  return { kind: "shift", places, grip: at - places[0].from };
}

/**
 * For the part of the page where shifts can be held. The browser only lets a finger that's down
 * already stop scrolling the page if something was listening like this when it touched.
 */
export function listenForHolds(frame: HTMLElement | null) {
  const listening = new AbortController();
  frame?.addEventListener("touchmove", () => {}, { passive: false, signal: listening.signal });
  return () => listening.abort();
}

/** Something picked up, with the pointer still held down. */
export type Drag = { held: Held; pointerId: number; touch: boolean; at: Point };

/**
 * Starts a drag, if the pointer moves before it's let go. A finger has to hold a shift still
 * instead, because moving straight away is how the page is scrolled.
 */
export function startDrag(event: PointerEvent<HTMLElement>, held: Held, onStart: (drag: Drag) => void) {
  const { currentTarget: frame, pointerId, clientX, clientY } = event;
  const touch = isFinger(event);
  const holding = touch && held.kind === "shift";
  const waiting = new AbortController();
  const { signal } = waiting;
  const start = (at: Point) => {
    waiting.abort();
    // So letting go outside the window still counts.
    frame.setPointerCapture(pointerId);
    // Now, or a quick flick could be over before anything is listening for the end of it.
    flushSync(() => onStart({ held, pointerId, touch, at }));
  };
  if (holding) {
    const timer = setTimeout(() => start({ x: clientX, y: clientY }), HOLD);
    signal.addEventListener("abort", () => clearTimeout(timer));
  }
  window.addEventListener(
    "pointermove",
    (move) => {
      const at = { x: move.clientX, y: move.clientY };
      // It was let go somewhere we couldn't see, like a right-click menu.
      if (!move.buttons) return waiting.abort();
      if (move.pointerId !== pointerId) return;
      if (Math.hypot(at.x - clientX, at.y - clientY) < (holding ? STILL : SLACK)) return;
      if (holding) waiting.abort();
      else start(at);
    },
    { signal },
  );
  window.addEventListener("pointerup", () => waiting.abort(), { signal });
  window.addEventListener("pointercancel", () => waiting.abort(), { signal });
}

/** What's under the pointer, and the box to mark. */
export type Found = { spot: Spot; box: HTMLElement };

/**
 * Whether letting go over the team does anything. It takes a shift off the rota, but on a phone
 * the team is right below the day, where a finger could easily slip.
 */
const canLeave = ({ kind }: Held, touch: boolean) => kind === "person" || (kind === "shift" && !touch);

function findSpot(held: Held, at: Point, touch: boolean): Found | null {
  const grip = held.kind === "end" ? held.grip : 0;
  const time = (lane: HTMLElement | null) =>
    lane && {
      spot: { on: "time" as const, day: Number(lane.dataset.lane), at: timeAt(lane, at, grip) },
      box: lane,
    };
  // These stay on their own day, wherever the pointer goes.
  if (held.kind === "end") return time(find("lane", held.places[0].day));
  if (held.kind === "draw") return time(find("lane", held.day));
  const under = document.elementFromPoint(at.x, at.y);
  const team = near(under, "team");
  if (team && canLeave(held, touch)) return { spot: { on: "team" }, box: team };
  const shift = held.kind === "person" && near(under, "shift");
  if (shift) return { spot: { on: "shift", placeId: shift.dataset.shift! }, box: shift };
  const lane = near(under, "lane");
  // With only one day to see, a finger can be anywhere beside it, except on another day's button.
  if (lane || held.kind === "person" || !touch || isWide() || near(under, "tab")) return time(lane);
  const shown = document.querySelector<HTMLElement>('[data-tab][aria-pressed="true"]');
  return shown && time(find("lane", shown.dataset.tab!));
}

const theChart = () => document.querySelector<HTMLElement>("[data-chart]")!;

/** How far to scroll the page and the chart, if the pointer is near one of their edges. */
function pullAt({ x, y }: Point, { held, touch, at: start }: Drag) {
  const team = document.querySelector("[data-team]")!;
  if (canLeave(held, touch) && holds(team, { x, y })) return null;
  // On smaller screens, the team is along the bottom.
  const { top } = team.getBoundingClientRect();
  const floor = top > innerHeight / 2 ? Math.min(top, innerHeight) : innerHeight;
  const box = theChart().getBoundingClientRect();
  const pull = (past: number) => within(0, past, EDGE) / 5;
  let down = pull(y - floor + EDGE) - pull(TOP_BAR + EDGE - y);
  // A shift that was already near an edge waits there, until it's dragged that way.
  if (held.kind !== "person" && down * (y - start.y) <= 0) down = 0;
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
  const listening = { capture: true, signal: ignoring.signal };
  window.addEventListener("click", (event) => event.stopPropagation(), listening);
  // Pressing again makes a click that counts, however soon it is.
  window.addEventListener("pointerdown", () => ignoring.abort(), listening);
  setTimeout(() => ignoring.abort(), 50);
}

// ---------- What it looks like ----------

/** How far along a day's lane a slot starts, and where it ends, out of 100. */
function shareOf(lane: HTMLElement, slot: Slot) {
  const { from, to } = timesOf(lane);
  // After midnight is still on the lane of the day before.
  const late = (slot.day - Number(lane.dataset.lane)) * DAY;
  return [slot.from, slot.to].map((at) => within(0, (late + at - from) / (to - from), 1) * 100);
}

/**
 * Marks where something would go. On a narrow screen `block` is the shift itself, which moves or
 * stretches there instead, and only has a mark if it can't stay.
 */
export function Target({
  plan: { where, refusal },
  box,
  block,
}: {
  plan: Plan;
  box: HTMLElement;
  block?: HTMLElement;
}) {
  const ends = typeof where === "object" && box.dataset.lane ? shareOf(box, where) : undefined;
  const [start, end] = ends ?? [];
  useLayoutEffect(() => {
    if (!block || start === undefined) return;
    const put = (top: string, height: string) => {
      block.style.setProperty("--top", top);
      block.style.setProperty("--height", height);
    };
    const before = ["--top", "--height"].map((name) => block.style.getPropertyValue(name));
    put(`${start}%`, `${end - start}%`);
    return () => put(before[0], before[1]);
  }, [block, start, end]);

  if (block && !refusal) return null;
  const Mark = box.tagName === "UL" ? "li" : "span";
  return createPortal(
    <Mark
      aria-hidden="true"
      style={
        ends &&
        (isWide()
          ? { left: `${start}%`, right: `${100 - end}%` }
          : { top: `${start}%`, bottom: `${100 - end}%`, left: block?.offsetLeft, width: block?.offsetWidth })
      }
      className={`pointer-events-none absolute inset-0 z-30 rounded-xl border-2 ${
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
  resting,
  children,
  planAt,
  onDrop,
  onDay,
  onStop,
}: {
  held: Held;
  drag?: Drag;
  /** What to say where letting go would change nothing. */
  resting?: string;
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
  const [over, setOver] = useState<{ plan: Plan; box: HTMLElement; block?: HTMLElement } | null>(null);

  const look = useEffectEvent((found: Found | null, copy: boolean) => {
    const plan = found && planAt(found.spot, copy);
    // A copy leaves the shift where it is.
    const block = "places" in held && !copy && !isWide() && find("shift", held.places[0].id)?.parentElement;
    setOver(plan && { plan, box: found.box, block: block && found.box.contains(block) ? block : undefined });
  });
  const drop = useEffectEvent((at: Point, copy: boolean) => {
    const found = findSpot(held, at, drag?.touch ?? false);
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
      const pull = drag && !day && pullAt(at, drag);
      if (pull) {
        // Only passing by doesn't count, or lifting a name off the bottom would move the page.
        nearEdgeSince ||= performance.now();
        if (performance.now() - nearEdgeSince > 300) {
          scrollBy({ top: pull.down, behavior: "instant" });
          theChart().scrollBy({ left: pull.right, behavior: "instant" });
        }
        soon();
      } else nearEdgeSince = 0;
      const found = findSpot(held, at, drag?.touch ?? false);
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
      if (drag.touch)
        // The page stays still under the finger, and holding on for longer doesn't open a menu.
        for (const name of ["touchmove", "contextmenu"])
          window.addEventListener(name, (event) => event.preventDefault(), { signal, passive: false });
    }
    return () => {
      listening.abort();
      clearTimeout(dayTimer);
      cancelAnimationFrame(frame);
    };
  }, [drag, held]);

  const { words = resting, refusal, warnings } = over?.plan ?? {};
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
