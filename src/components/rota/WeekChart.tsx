import { Copy, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { AppLink } from "@/components/app/App";
import { ratings as ratingLooks } from "@/components/stress/RatingMark";
import { Tray } from "@/components/Tray";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Fit } from "@/rota/edit";
import { addDays, clock, dayNames, hoursWords } from "@/rota/time";
import {
  chartHours,
  intoLines,
  openSlot,
  skillNames,
  type PlacedShift,
  type Problem,
  type RotaTeam,
  type Slot,
} from "@/rota/week";
import type { StressRating } from "@/solver/stress";
import type { Id } from "@/solver/types";
import { colourOf } from "./colours";

/** The most names on one shift before the rest become a number. */
const MOST_NAMES = 12;
/** On a wide screen, the chart has a column for every 15 minutes. */
const COLUMN = 15;
/** On a narrow one, the least room for each of several shifts side by side, in rem. */
const NARROWEST = 3.5;
/** And the room left beside them all, to add another shift at the same time. */
const SPARE = 1.25;

type Item = Slot & { shift?: PlacedShift };
type Times = { from: number; to: number };

/** What can be done to a week. Left out for one that's over. */
export type Editing = {
  /** Whoever is being put on shifts, and how each shift suits them. */
  person?: Id;
  fits?: Map<Id, Fit>;
  /** A place on the shift that's being moved. */
  moving?: Id;
  /** A place on the shift that was tapped, so a finger can drag its ends. */
  selected?: Id;
  /** Places that have just changed. */
  landed: Set<Id>;
  onShift: (placeId: Id, event: MouseEvent<HTMLElement>) => void;
  /** An empty time was pressed. `gap` is one of the times when nobody is working. */
  onTime: (event: MouseEvent<HTMLElement>, day: number, gap?: Times) => void;
  onCopy: (day: number, days: number[]) => void;
};

/** What a repair does to one place. Until `now` has someone's name, it needs cover. */
export type Swap = {
  was?: string;
  now?: string;
  /** Which of the sentences beside the week is about it. */
  step?: number;
  /** It needs cover. Otherwise someone only comes off it to cover another shift. */
  open?: boolean;
  /** Whoever it's for has said yes. */
  agreed?: boolean;
};
/** Shown instead of editing while someone is out. */
export type Repairing = {
  swaps: Map<Id, Swap>;
  /** There's a repair to look at, so everything it doesn't touch fades away. */
  settled: boolean;
  /** A shift that needs cover was pressed. Left out if it's only a test. */
  onShift?: (placeIds: Id[]) => void;
};
/** Shown instead of editing while the week is tested: what would happen without each person. */
export type Tested = {
  ratings: Map<Id, StressRating>;
  onPlace: (placeId: Id) => void;
};
/** Who goes first when a shift has more names than fit. */
const worstFirst: StressRating[] = ["safe", "unknown", "fragile", "breaks"];

/** How many hours the shortest shift is. */
const shortest = (shifts: Slot[]) => Math.min(...shifts.map(({ from, to }) => (to - from) / 60));
/** How tall an hour is on a narrow screen, in rem. A wide screen always fits the whole week. */
const hourHeight = (shifts: Slot[]) => Math.min(4.5, Math.max(3, 3 / shortest(shifts)));

/** Where a block goes: on a line across a wide screen, or in a column down a narrow one. */
const blockPlace =
  "@container flex lg:relative lg:mx-px max-lg:absolute max-lg:top-(--top) max-lg:left-[calc((100%-var(--spare))*var(--left))] max-lg:h-(--height) max-lg:w-[calc((100%-var(--spare))*var(--width))] max-lg:p-px";

/**
 * The week, with days down the side and time across the top. Narrow screens show one day at a
 * time, with time running down it like a calendar. It's the same page either way, so everything
 * is placed twice: `lg:` is for wide screens, and `max-lg:` for narrow ones. Dragging is in
 * Carry.tsx, which finds things here by their data attributes.
 */
export function WeekChart({
  team,
  week,
  shifts,
  problems,
  today,
  day: shownDay,
  onDay,
  editing,
  outs,
  repair,
  tested,
}: {
  team: RotaTeam;
  week: string;
  shifts: PlacedShift[];
  problems: Problem[];
  today?: number;
  day: number;
  onDay: (day: number) => void;
  editing?: Editing;
  /** Places that someone is out for, with their name. */
  outs?: Map<Id, string>;
  repair?: Repairing;
  tested?: Tested;
}) {
  const [wholeWeek, setWholeWeek] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const [firstSwap] = repair ? shifts.flatMap(({ id }) => (repair.swaps.has(id) ? id : [])) : [];
  // With lots of shifts at once, a narrow chart scrolls sideways, so it starts with something the repair changes in view.
  useEffect(() => {
    const box = region.current;
    const tags = [...(box?.querySelectorAll<HTMLElement>("[data-swap]") ?? [])].filter((tag) => tag.offsetParent);
    if (!box || !firstSwap || !tags.length) return;
    const left = Math.min(...tags.map((tag) => tag.getBoundingClientRect().left));
    // The days, or the hours on a narrow screen, stay put on the left.
    const beside = box.querySelector("li > .sticky")?.clientWidth ?? 0;
    box.scrollTo({ left: box.scrollLeft + left - box.getBoundingClientRect().left - beside - 40, behavior: "instant" });
  }, [firstSwap, shownDay]);
  // An hour to spare on each side, so shifts can be dragged there.
  const { from, to } = chartHours(shifts, team.hours, editing ? 1 : 0);
  const along = (minutes: number) => `${((minutes / 60 - from) / (to - from)) * 100}%`;
  const column = (minutes: number) => Math.round((minutes - from * 60) / COLUMN) + 1;
  const step = to - from > 24 ? 4 : to - from > 16 ? 3 : 2;
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  /** The hours with a label and a line. A narrow screen has room for them all. */
  const marks = hours.filter((_, i) => i % step === 0);
  const tall = hourHeight(shifts);
  const warned = new Set(
    problems.flatMap(({ kind, shiftId, together }) => (shiftId && kind !== "empty" && !together ? shiftId : [])),
  );
  /** Shifts where nobody has one of the skills. */
  const unskilled = new Set(problems.flatMap(({ shiftId, together }) => (shiftId && together ? shiftId : [])));
  const isOpen = (day: number) => !team.hours.length || team.hours.some(({ weekday }) => weekday === day + 1);

  return (
    <Tray>
      {/* Always in reach, because a day is longer than the screen. */}
      <div
        className="sticky top-0 z-30 flex gap-1 border-b bg-background p-3 md:top-17 lg:hidden"
        role="group"
        aria-label="Day to show"
      >
        {dayNames.map((name, day) => {
          const swaps = shifts.flatMap(({ id, day: on }) => (on === day ? (repair?.swaps.get(id) ?? []) : []));
          const gap = shifts.some(({ id, day: on }) => on === day && tested?.ratings.get(id) === "breaks");
          const trouble = gap || problems.some(({ days }) => days.includes(day)) || swaps.some(({ now }) => !now);
          const step = Math.min(...swaps.map(({ step = Infinity }) => step));
          return (
            <button
              key={name}
              type="button"
              data-tab={day}
              aria-pressed={day === shownDay}
              onClick={() => onDay(day)}
              className={`relative h-11 min-w-0 flex-1 cursor-pointer rounded-full text-sm font-semibold transition-colors ${
                day === shownDay ? "bg-primary text-primary-foreground" : "hover:bg-accent"
              }`}
            >
              {name.slice(0, 3)}
              {(trouble || step < Infinity) && (
                <>
                  <span className="sr-only">
                    {gap ? ", has a gap with no backup" : trouble ? ", needs attention" : ", changes"}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`absolute -top-1 right-0 grid size-4 place-items-center rounded-full text-[0.625rem] leading-none font-bold text-white ${
                      trouble ? "bg-shift-red" : "bg-primary ring-2 ring-background"
                    }`}
                  >
                    {gap ? ratingLooks.breaks.sign : trouble ? "!" : step}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* Focusable, so a long day can be scrolled with the keyboard. */}
      <div
        ref={region}
        id="week"
        data-chart
        tabIndex={0}
        role="region"
        aria-label="The week"
        className={`relative isolate overflow-x-auto -outline-offset-3 lg:overflow-clip ${
          editing ? "select-none [-webkit-touch-callout:none]" : ""
        }`}
      >
        <div className="max-lg:w-max max-lg:min-w-full max-lg:p-2 lg:p-5">
          <div aria-hidden="true" className="relative ml-28 h-7 text-sm text-muted-foreground max-lg:hidden">
            {marks.map((hour) => (
              <span
                key={hour}
                style={{ left: along(hour * 60) }}
                className={`absolute whitespace-nowrap ${
                  hour === from ? "" : hour === to ? "-translate-x-full" : "-translate-x-1/2"
                }`}
              >
                {clock(hour * 60)}
              </span>
            ))}
          </div>
          <ul>
            {dayNames.map((dayName, day) => {
              const open = team.hours.map(openSlot).find((slot) => slot.day === day);
              const own = shifts.filter((shift) => shift.day === day);
              // Only a wide screen has room for the whole week, so only that leaves days out.
              const folded = repair?.settled && !wholeWeek && !own.some(({ id }) => repair.swaps.has(id));
              const gaps = problems.flatMap(({ gap, days }) => (gap && days.includes(day) ? gap : []));
              const items: Item[] = [
                ...own.map((shift) => ({ ...shift, shift })),
                ...gaps.map((gap) => ({ day, ...gap })),
              ];
              const keyOf = ({ shift, from, to }: Item) => `${shift ? shift.skillIds : "gap"} ${from} ${to}`;
              const blocks = intoLines(items, keyOf);
              // On a narrow screen, a time when nobody is working is behind the shifts, not beside them.
              const columns = new Map(
                intoLines(items.filter(({ shift }) => shift), keyOf).map((block) => [block.key, block]),
              );
              return (
                <li key={dayName} className={`lg:flex lg:border-t ${day === shownDay ? "" : "max-lg:hidden"}`}>
                  <div className="sticky left-0 z-40 shrink-0 bg-background max-lg:flex max-lg:w-fit max-lg:items-center max-lg:gap-3 max-lg:px-1 max-lg:pb-1 lg:w-28 lg:pt-2.5 lg:pr-1 lg:pb-3">
                    <div className="flex min-h-8 items-center gap-1">
                      <h2 className="flex items-center gap-1 font-semibold">
                        <span className="lg:hidden">{dayName}</span>
                        <span aria-hidden="true" className="max-lg:hidden">
                          {dayName.slice(0, 3)}
                        </span>
                        <span className="sr-only max-lg:hidden">{dayName}</span>{" "}
                        <span className={day === today ? "rounded-full bg-primary px-2 text-primary-foreground" : ""}>
                          {Number(addDays(week, day).slice(8))}
                        </span>
                        {day === today && <span className="lg:sr-only">Today</span>}
                      </h2>
                      {editing && own.length > 0 && (
                        <CopyDay
                          day={day}
                          // Days that are over don't need any more shifts.
                          others={dayNames.flatMap((_, other) =>
                            other !== day && other >= (today ?? 0) ? other : [],
                          )}
                          isOpen={isOpen}
                          onCopy={(days) => editing.onCopy(day, days)}
                        />
                      )}
                    </div>
                    {team.hours.length > 0 && (
                      <p className="text-sm text-muted-foreground">
                        {!open
                          ? "Closed"
                          : open.to - open.from === 24 * 60
                            ? "Open all day"
                            : hoursWords(open.from, open.to)}
                      </p>
                    )}
                  </div>
                  {folded && <p className="pt-3 pl-3 text-muted-foreground max-lg:hidden">No changes</p>}
                  <div className={`flex min-w-0 flex-1 max-lg:py-2 ${folded ? "lg:hidden" : ""}`}>
                    {day === shownDay && (
                      <div
                        aria-hidden="true"
                        className="sticky left-0 z-40 w-10 shrink-0 bg-background text-xs text-muted-foreground lg:hidden"
                      >
                        {hours.map((hour) => (
                          <span
                            key={hour}
                            style={{ top: along(hour * 60) }}
                            className="absolute right-1.5 -translate-y-1/2 whitespace-nowrap"
                          >
                            {hour % 24 ? clock(hour * 60) : "12am"}
                          </span>
                        ))}
                      </div>
                    )}
                    <ul
                      data-lane={day}
                      data-from={from * 60}
                      data-to={to * 60}
                      onClick={(event) => event.target === event.currentTarget && editing?.onTime(event, day)}
                      className={`relative flex-1 max-lg:h-(--long) max-lg:min-w-(--wide) lg:grid lg:min-h-20 lg:min-w-0 lg:content-start lg:gap-y-1 lg:pt-2 ${
                        editing ? "cursor-cell lg:pb-5" : "lg:pb-2"
                      }`}
                      style={
                        {
                          gridTemplateColumns: `repeat(${((to - from) * 60) / COLUMN}, minmax(0, 1fr))`,
                          "--long": `${(to - from) * tall}rem`,
                          "--wide": `${Math.max(1, ...[...columns.values()].map(({ lines }) => lines)) * NARROWEST + SPARE}rem`,
                        } as CSSProperties
                      }
                    >
                      {/* Grey is when you're closed. */}
                      {team.hours.length > 0 &&
                        (open ? [[from * 60, open.from], [open.to, to * 60]] : [[from * 60, to * 60]]).map(
                          ([start, end]) =>
                            end > start && (
                              <li
                                key={start}
                                aria-hidden="true"
                                style={{ "--start": along(start), "--rest": `calc(100% - ${along(end)})` } as CSSProperties}
                                className="pointer-events-none absolute bg-muted max-lg:inset-x-0 max-lg:top-(--start) max-lg:bottom-(--rest) lg:inset-y-0 lg:right-(--rest) lg:left-(--start)"
                              />
                            ),
                        )}
                      {(day === shownDay ? hours : marks).map((hour) => (
                        <li
                          key={hour}
                          aria-hidden="true"
                          style={{ "--at": along(hour * 60) } as CSSProperties}
                          className={`pointer-events-none absolute bg-border max-lg:inset-x-0 max-lg:top-(--at) max-lg:h-px lg:inset-y-0 lg:left-(--at) lg:w-px ${
                            marks.includes(hour) ? "" : "lg:hidden"
                          }`}
                        />
                      ))}
                      {!blocks.length && (
                        <li className="pointer-events-none text-muted-foreground max-lg:absolute max-lg:inset-x-0 max-lg:top-1/3 max-lg:text-center lg:relative lg:col-span-full lg:self-center lg:pt-2 lg:pl-3">
                          No shifts
                        </li>
                      )}
                      {blocks.map((block) => {
                        const { line, lines } = columns.get(block.key) ?? { line: 0, lines: 1 };
                        const place = {
                          gridRow: block.line + 1,
                          gridColumn: `${column(block.from)} / ${Math.max(column(block.to), column(block.from) + 1)}`,
                          "--top": along(block.from),
                          "--height": `${((block.to - block.from) / 60 / (to - from)) * 100}%`,
                          "--left": line / lines,
                          "--width": 1 / lines,
                          "--spare": editing && columns.has(block.key) ? `${SPARE}rem` : "0rem",
                        } as CSSProperties;
                        const [{ shift }] = block.items;
                        const when = hoursWords(block.from, block.to);
                        if (!shift)
                          return (
                            <li key={block.key} style={place} className={blockPlace}>
                              <button
                                type="button"
                                onClick={(event) => editing?.onTime(event, day, { from: block.from, to: block.to })}
                                className="hatch @container relative flex min-w-0 flex-1 cursor-cell justify-center overflow-clip p-1 lg:min-h-10 lg:items-center lg:rounded-xl"
                              >
                                {/* The lines alone say it, where the word doesn't fit. */}
                                <span className="self-start rounded-full bg-background px-1.5 py-0.5 text-sm font-semibold @max-[4rem]:sr-only max-lg:sticky max-lg:right-1 max-lg:left-11 lg:self-center">
                                  Nobody
                                  <span className="sr-only">
                                    {" "}
                                    from {when} on {dayName}. Add a shift
                                  </span>
                                </span>
                              </button>
                            </li>
                          );
                        const selected = block.items.some((item) => item.shift!.id === editing?.selected);
                        return (
                          <li
                            key={block.key}
                            data-block
                            style={place}
                            className={`${blockPlace} lg:self-start ${
                              selected || shift.id === editing?.moving ? "z-10" : "max-lg:z-1"
                            }`}
                          >
                            <Shift
                              team={team}
                              places={block.items.map((item) => item.shift!)}
                              warned={warned}
                              unskilled={unskilled}
                              when={when}
                              day={dayName}
                              room={roomFor(((block.to - block.from) / 60) * tall, lines)}
                              selected={selected}
                              editing={editing}
                              outs={outs}
                              repair={repair}
                              tested={tested}
                            />
                            {selected && <Handles />}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      {repair && (
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 border-t p-4 ${repair.onShift ? "" : "max-lg:hidden"}`}>
          <Button
            variant="secondary"
            size="sm"
            className={`max-lg:hidden ${repair.settled ? "" : "invisible"}`}
            aria-pressed={wholeWeek}
            onClick={() => setWholeWeek(!wholeWeek)}
          >
            {wholeWeek ? "Show only what changes" : "Show the whole week"}
          </Button>
          {repair.onShift && <p className="text-sm text-muted-foreground">Not out after all? Press their shift.</p>}
        </div>
      )}
      {tested && (
        <p className="border-t px-5 py-3 text-sm text-muted-foreground">Press a name to see what would happen.</p>
      )}
      {editing && (
        <p className="border-t px-5 py-3 text-sm text-muted-foreground">
          <span className="pointer-coarse:hidden">
            Click or drag across an empty time to add a shift. Drag a shift to move it, or its ends to change
            the times.
          </span>
          <span className="not-pointer-coarse:hidden">
            Tap an empty time to add a shift. Tap a shift to change its times, or hold it and drag to move it.
          </span>{" "}
          {!team.hours.length && (
            <>
              <AppLink href="/app/settings" className="font-semibold text-foreground underline underline-offset-4">
                Add your opening hours
              </AppLink>{" "}
              to see any time when nobody is working.
            </>
          )}
        </p>
      )}
    </Tray>
  );
}

/** Puts a day's shifts on other days as well. */
function CopyDay({
  day,
  others,
  isOpen,
  onCopy,
}: {
  day: number;
  others: number[];
  isOpen: (day: number) => boolean;
  onCopy: (days: number[]) => void;
}) {
  const open = others.filter(isOpen);
  if (!others.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Copy ${dayNames[day]}`}
        title={`Copy ${dayNames[day]}`}
        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground aria-expanded:bg-accent"
      >
        <Copy className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel>Copy {dayNames[day]} to</DropdownMenuLabel>
        {open.length > 1 && (
          <>
            <DropdownMenuItem onSelect={() => onCopy(open)}>
              {open.length === others.length ? "Every other day" : "Every other open day"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {others.map((other) => (
          <DropdownMenuItem key={other} onSelect={() => onCopy([other])}>
            {dayNames[other]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * About how many names fit on a narrow screen, where a block is only as tall as its shift is long.
 * `height` is in rem, and `lines` is how many blocks share the width.
 */
const roomFor = (height: number, lines: number) =>
  Math.max(1, Math.floor((height - 2.25) / 1.625)) * Math.max(1, Math.floor(4 / lines));

/**
 * Something for a finger to hold at each end of a shift. They reach outwards, to leave room
 * between them. Down a narrow screen they're in opposite corners, clear of the words.
 */
const Handles = () =>
  (["from", "to"] as const).map((end) => (
    <span
      key={end}
      data-end={end}
      aria-hidden="true"
      className={`absolute z-10 flex size-11 touch-none max-lg:justify-center lg:top-1/2 lg:-translate-y-1/2 lg:items-center ${
        end === "from"
          ? "max-lg:-top-8 max-lg:right-0 max-lg:pt-6 lg:-left-8 lg:pl-6"
          : "max-lg:-bottom-8 max-lg:left-0 max-lg:pt-1 lg:-right-8 lg:pl-1"
      }`}
    >
      <span className="size-4 shrink-0 rounded-full border-3 border-foreground bg-background" />
    </span>
  ));

function Shift({
  team,
  places,
  warned,
  unskilled,
  when,
  day,
  room,
  selected,
  editing,
  outs,
  repair,
  tested,
}: {
  team: RotaTeam;
  places: PlacedShift[];
  /** Shifts that break a rule for whoever is on them. */
  warned: Set<string>;
  /** Shifts that nobody has one of the skills for. */
  unskilled: Set<string>;
  when: string;
  day: string;
  /** About how many names fit on a narrow screen. */
  room: number;
  selected: boolean;
  editing?: Editing;
  outs?: Map<Id, string>;
  repair?: Repairing;
  tested?: Tested;
}) {
  const [{ id, skillIds }] = places;
  const people = places
    .filter(({ id, staffId }) => staffId || repair?.swaps.has(id) || outs?.has(id))
    .map(({ id, staffId }) => {
      const swap = repair?.swaps.get(id);
      const rating = tested?.ratings.get(id);
      const name = team.staff.find((person) => person.id === staffId)?.name ?? "Removed";
      const first = rating
        ? worstFirst.indexOf(rating) + 1
        : (swap || outs?.has(id) ? 2 : 0) + Number(warned.has(id));
      return { id, staffId, name, swap, rating, first };
    })
    // Whatever changes, then anyone with a warning, or the worst test, so they're never hidden in "more".
    .sort((a, b) => b.first - a.first || a.name.localeCompare(b.name));
  const empty = places.length - people.length;
  const extra = people.length - MOST_NAMES;
  const shown = extra > 1 ? people.slice(0, MOST_NAMES) : people;
  // The number takes the place of a name.
  const spaces = Math.min(room - (empty ? 1 : 0), shown.length);
  const fitting = people.length > spaces ? Math.max(1, spaces - 1) : spaces;
  const fits = places.map(({ id }) => editing?.fits?.get(id));
  const fit = fits.includes("on") ? "on" : fits[0];
  // Grey, for whoever is held and already working then, or if a repair doesn't touch it, or to let
  // the marks of a test stand out. The skill's name is still there.
  const quiet = !!tested || fit === "busy" || (repair?.settled && !people.some(({ swap }) => swap));
  const needy = places.flatMap(({ id }) => (repair?.swaps.get(id)?.open ? id : []));
  /** Red until someone has agreed to cover, or whoever is out can come in after all. */
  const red =
    places.some(({ id }) => outs?.has(id)) ||
    needy.some((id) => !repair!.swaps.get(id)!.agreed) ||
    people.some(({ swap }) => swap && !swap.now);
  const colour = quiet ? "bg-muted text-muted-foreground" : red ? "bg-shift-red text-white" : colourOf(team, ...skillIds);
  const landed = (id: Id) => (editing?.landed.has(id) ? "landed" : "");
  const tag =
    "flex min-h-6 max-w-full items-center gap-1 rounded-md px-1.5 text-sm leading-tight font-semibold lg:min-h-8.5 lg:rounded-lg lg:px-3 lg:text-base lg:@max-[6rem]:rounded-md lg:@max-[6rem]:px-1 lg:@max-[6rem]:text-xs";
  /** A very short shift cuts its words off on a wide screen. Hovering shows them all. */
  const title = [
    `${skillNames(team, skillIds)}, ${when}`,
    ...people.map(({ id, name, swap }) => swap?.now ?? (outs?.has(id) ? `${outs.get(id)}’s out` : swap ? "Nobody" : name)),
    ...(empty ? [empty === 1 ? "Nobody yet" : `${empty} places empty`] : []),
  ].join("\n");
  const contents = (
    <>
      <span className="w-full min-w-0 px-0.5 text-[0.8125rem] leading-tight wrap-anywhere @max-[4rem]:text-xs lg:px-1.5 lg:py-0.5 lg:text-[0.9375rem] lg:@max-[6rem]:px-0.5 lg:@max-[6rem]:text-xs">
        {places.some(({ id }) => unskilled.has(id)) && (
          <TriangleAlert
            className="mr-1 inline size-4 fill-shift-yellow align-text-bottom text-foreground"
            aria-label="Warning"
            strokeWidth={2}
          />
        )}
        <strong className="font-semibold lg:@max-[6rem]:block lg:@max-[3.25rem]:truncate lg:@max-[3.25rem]:text-clip">{skillNames(team, skillIds)}</strong>
        <span className="sr-only"> on {day},</span>{" "}
        <span className="lg:@min-[8.75rem]:whitespace-nowrap lg:@max-[3.25rem]:sr-only">{when}</span>
      </span>
      {empty > 0 && (
        <span
          className={`hatch text-foreground ${tag} ${places.some(({ id, staffId }) => !staffId && landed(id)) ? "landed" : ""}`}
        >
          <span className="truncate">{empty === 1 ? "Nobody yet" : `${empty} places empty`}</span>
        </span>
      )}
      {shown.map(({ id, staffId, name, swap, rating }, i) =>
        swap ? (
          <SwapTag key={id} swap={swap} className={tag} />
        ) : rating ? (
          <button
            key={id}
            type="button"
            onClick={() => tested!.onPlace(id)}
            className={`${tag} cursor-pointer transition-[filter] hover:brightness-90 ${i < fitting ? "" : "max-lg:hidden"} ${
              rating === "safe" ? "bg-background text-foreground" : ratingLooks[rating].colour
            }`}
          >
            <span aria-hidden="true">{ratingLooks[rating].sign}</span>
            <span className="truncate">{name}</span>
            <span className="sr-only">. {ratingLooks[rating].words}</span>
          </button>
        ) : outs?.has(id) ? (
          <span key={id} className={`ring-2 ring-white ring-inset ${tag} ${i < fitting ? "" : "max-lg:hidden"}`}>
            <span className="lg:truncate">{outs.get(id)}’s out</span>
          </span>
        ) : (
          <span
            key={id}
            data-place={id}
            className={`${tag} ${i < fitting ? "" : "max-lg:hidden"} ${landed(id)} ${
              editing?.person === staffId
                ? "bg-primary text-primary-foreground"
                : `bg-background ${quiet || repair?.settled ? "text-muted-foreground" : "text-foreground"}`
            } ${editing ? "lg:cursor-grab lg:hover:ring-2 lg:hover:ring-foreground/40" : ""}`}
          >
            {warned.has(id) && (
              <TriangleAlert
                className="size-4 shrink-0 fill-shift-yellow text-foreground"
                aria-label="Warning"
                strokeWidth={2}
              />
            )}
            <span className="truncate">{name}</span>
          </span>
        ),
      )}
      {extra > 1 && <span className="px-1.5 text-sm font-semibold max-lg:hidden">and {extra} more</span>}
      {people.length > fitting && (
        <span className="px-1.5 text-sm font-semibold lg:hidden">
          <span aria-hidden="true">+{people.length - fitting}</span>
          <span className="sr-only">and {people.length - fitting} more</span>
        </span>
      )}
    </>
  );
  const look = `flex min-w-0 flex-1 flex-wrap content-start items-center gap-0.5 rounded-lg p-0.5 text-left max-lg:overflow-hidden lg:gap-1 lg:rounded-xl lg:p-1.5 lg:@max-[6rem]:p-1 ${colour}`;
  if (!editing) {
    const onShift = needy.length ? repair?.onShift : undefined;
    if (!onShift) return <div title={title} className={look}>{contents}</div>;
    return (
      <button
        type="button"
        title={title}
        onClick={() => onShift(needy)}
        className={`${look} cursor-pointer transition-[filter] hover:brightness-90`}
      >
        {contents}
        <span className="sr-only">. Doesn’t need cover any more?</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      data-shift={id}
      title={title}
      aria-current={selected || undefined}
      onClick={(event) => editing.onShift(id, event)}
      className={`group relative ${look} ${editing.person ? "cursor-pointer" : "cursor-grab"} ${
        editing.moving === id ? "lg:opacity-40" : ""
      } ${selected ? "shadow-window ring-2 ring-foreground" : ""}`}
    >
      {contents}
      {fit === "busy" && <span className="sr-only">, already working then</span>}
      {fit === "warned" && (
        <span className="absolute top-0.5 right-0.5 grid size-5 place-items-center rounded-full bg-shift-yellow text-xs font-bold text-foreground ring-2 ring-background lg:-top-1.5 lg:-right-1.5">
          <span aria-hidden="true">!</span>
          <span className="sr-only">, would break a rule</span>
        </span>
      )}
      {/* The ends, for a mouse. */}
      {!editing.person &&
        ["max-lg:top-0 lg:left-0", "max-lg:bottom-0 lg:right-0"].map((side) => (
          <span
            key={side}
            aria-hidden="true"
            className={`absolute flex items-center justify-center max-lg:inset-x-0 max-lg:h-1.75 max-lg:cursor-ns-resize lg:inset-y-0 lg:w-1.75 lg:cursor-ew-resize ${side}`}
          >
            <span className="h-0.75 w-4 rounded-full bg-current opacity-0 transition-opacity group-hover:opacity-60 lg:h-4 lg:w-0.75" />
          </span>
        ))}
    </button>
  );
}

/** A place that needs cover. It's red until someone new slides in. */
const SwapTag = ({ swap: { was, now, step, open }, className }: { swap: Swap; className: string }) => (
  <span data-swap className="flex max-w-full overflow-hidden rounded-md bg-shift-red text-white lg:rounded-lg">
    <span
      key={now ?? ""}
      className={`${className} ${
        now ? "step-in bg-primary text-primary-foreground" : "ring-2 ring-white ring-inset"
      }`}
    >
      {step && (
        <span className="grid size-4.5 shrink-0 place-items-center rounded-full bg-background text-xs font-bold text-foreground lg:size-5">
          {step}
        </span>
      )}
      <span className="truncate">{now ?? "Nobody"}</span>
      {was && (
        <span className="truncate text-xs font-normal @max-[10rem]:sr-only lg:text-sm">
          {now ? `was ${was}’s` : open ? `${was}’s out` : `${was} comes off`}
        </span>
      )}
    </span>
  </span>
);
