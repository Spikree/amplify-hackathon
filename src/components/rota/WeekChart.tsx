import { Copy, Plus, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { CSSProperties, MouseEvent } from "react";
import { Tray } from "@/components/Tray";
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
  skillName,
  type PlacedShift,
  type Problem,
  type RotaTeam,
  type Slot,
} from "@/rota/week";
import type { Id } from "@/solver/types";
import { colourOf } from "./colours";

/** The most names on one shift before the rest become a number. */
const MOST_NAMES = 12;
/** The chart has a column for every 15 minutes. */
const COLUMN = 15;

type Item = Slot & { shift?: PlacedShift };
type Times = { from: number; to: number };

/** What can be done to a week. Left out for one that's over. */
export type Editing = {
  /** Whoever is being put on shifts, and how each shift suits them. */
  person?: Id;
  fits?: Map<Id, Fit>;
  /** A place on the shift that's being moved. */
  moving?: Id;
  /** Places that have just changed. */
  landed: Set<Id>;
  onShift: (placeId: Id, event: MouseEvent<HTMLElement>) => void;
  /** An empty time was pressed. `gap` is one of the times when nobody is working. */
  onTime: (event: MouseEvent<HTMLElement>, day: number, gap?: Times) => void;
  onCopy: (day: number, days: number[]) => void;
};

/**
 * How wide an hour has to be, in rem, for the shortest shift to fit a name. Past what the screen
 * has room for, the chart scrolls sideways.
 */
const hourWidth = (shifts: Slot[]) =>
  Math.min(8.75, Math.max(2, 8.75 / Math.min(...shifts.map(({ from, to }) => (to - from) / 60))));

/**
 * The week, with days down the side and time across the top. Phones show one day at a time, as
 * a list, because the bars would be too narrow to read. Dragging is in Carry.tsx, which finds
 * things here by their data attributes.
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
}: {
  team: RotaTeam;
  week: string;
  shifts: PlacedShift[];
  problems: Problem[];
  today?: number;
  day: number;
  onDay: (day: number) => void;
  editing?: Editing;
}) {
  // An hour to spare on each side, so shifts can be dragged there.
  const { from, to } = chartHours(shifts, team.hours, editing ? 1 : 0);
  const across = (minutes: number) => `${((minutes / 60 - from) / (to - from)) * 100}%`;
  const column = (minutes: number) => Math.round((minutes - from * 60) / COLUMN) + 1;
  const step = to - from > 24 ? 4 : to - from > 16 ? 3 : 2;
  const marks = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
  const warned = new Set(
    problems.flatMap(({ kind, shiftId }) => (shiftId && kind !== "empty" ? shiftId : [])),
  );
  const isOpen = (day: number) => !team.hours.length || team.hours.some(({ weekday }) => weekday === day + 1);

  return (
    <Tray>
      <div className="flex gap-1 p-3 pb-0 lg:hidden" role="group" aria-label="Day to show">
        {dayNames.map((name, day) => {
          const trouble = problems.some(({ days }) => days.includes(day));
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
              {trouble && (
                <>
                  <span className="sr-only">, needs attention</span>
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 right-0 grid size-4 place-items-center rounded-full bg-shift-red text-[0.625rem] leading-none font-bold text-white"
                  >
                    !
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* Focusable, so a long day can be scrolled with the keyboard. */}
      <div
        id="week"
        data-chart
        tabIndex={0}
        role="region"
        aria-label="The week"
        className={`relative overflow-x-auto -outline-offset-3 ${editing ? "lg:select-none" : ""}`}
      >
        <div
          className="p-4 max-lg:min-w-0! lg:p-5"
          style={{ minWidth: `${(to - from) * hourWidth(shifts) + 9.5}rem` }}
        >
          <div aria-hidden="true" className="relative ml-28 h-7 text-sm text-muted-foreground max-lg:hidden">
            {marks.map((hour) => (
              <span
                key={hour}
                style={{ left: across(hour * 60) }}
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
              const gaps = problems.flatMap(({ gap, days }) => (gap && days.includes(day) ? gap : []));
              const items: Item[] = [
                ...own.map((shift) => ({ ...shift, shift })),
                ...gaps.map((gap) => ({ day, ...gap })),
              ];
              const blocks = intoLines(
                items,
                ({ shift, from, to }) => `${shift ? shift.skillId : "gap"} ${from} ${to}`,
              );
              return (
                <li
                  key={dayName}
                  className={`max-lg:py-2 lg:flex lg:border-t ${day === shownDay ? "" : "max-lg:hidden"}`}
                >
                  <div className="shrink-0 pb-3 lg:sticky lg:left-0 lg:z-20 lg:w-28 lg:bg-background lg:pt-2.5 lg:pr-1">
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
                  <ul
                    data-lane={day}
                    data-from={from * 60}
                    data-to={to * 60}
                    onClick={(event) => event.target === event.currentTarget && editing?.onTime(event, day)}
                    className={`relative flex min-w-0 flex-1 flex-col gap-1.5 lg:grid lg:min-h-16 lg:content-start lg:gap-y-1 lg:pt-2 ${
                      editing ? "lg:cursor-cell lg:pb-5" : "lg:pb-2"
                    }`}
                    style={{ gridTemplateColumns: `repeat(${((to - from) * 60) / COLUMN}, minmax(0, 1fr))` }}
                  >
                    {/* Grey is when you're closed. */}
                    {team.hours.length > 0 &&
                      (open ? [[from * 60, open.from], [open.to, to * 60]] : [[from * 60, to * 60]]).map(
                        ([start, end]) =>
                          end > start && (
                            <li
                              key={start}
                              aria-hidden="true"
                              style={{ left: across(start), right: `calc(100% - ${across(end)})` }}
                              className="pointer-events-none absolute inset-y-0 bg-muted max-lg:hidden"
                            />
                          ),
                      )}
                    {marks.map((hour) => (
                      <li
                        key={hour}
                        aria-hidden="true"
                        style={{ left: across(hour * 60) }}
                        className="pointer-events-none absolute inset-y-0 w-px bg-border max-lg:hidden"
                      />
                    ))}
                    {!blocks.length && (
                      <li className="pointer-events-none relative self-center pt-2 pl-3 text-muted-foreground max-lg:p-0 lg:col-span-full">
                        No shifts
                      </li>
                    )}
                    {blocks.map((block) => {
                      const place: CSSProperties = {
                        gridRow: block.line + 1,
                        gridColumn: `${column(block.from)} / ${Math.max(column(block.to), column(block.from) + 1)}`,
                      };
                      const [{ shift }] = block.items;
                      const when = hoursWords(block.from, block.to);
                      if (!shift)
                        return (
                          <li key={block.key} style={place} className="relative mx-px flex">
                            <button
                              type="button"
                              data-at={block.from}
                              onClick={(event) => editing?.onTime(event, day, { from: block.from, to: block.to })}
                              className="hatch @container relative flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center overflow-hidden rounded-xl p-1 lg:cursor-cell"
                            >
                              {/* The lines alone say it, where the word doesn't fit. */}
                              <span className="rounded-full bg-background px-1.5 py-0.5 text-sm font-semibold @max-[4rem]:sr-only">
                                Nobody
                                <span className="lg:sr-only"> from {when}</span>
                                <span className="sr-only"> on {dayName}. Add a shift</span>
                              </span>
                            </button>
                          </li>
                        );
                      return (
                        <li key={block.key} style={place} className="relative mx-px flex self-start max-lg:self-stretch">
                          <Shift
                            team={team}
                            places={block.items.map((item) => item.shift!)}
                            warned={warned}
                            when={when}
                            day={dayName}
                            editing={editing}
                          />
                        </li>
                      );
                    })}
                    {editing && (
                      <li className="flex lg:hidden">
                        <button
                          type="button"
                          data-at={gaps[0]?.from ?? open?.from ?? 540}
                          onClick={(event) => editing.onTime(event, day)}
                          className="relative flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-input font-semibold"
                        >
                          <Plus className="size-4" /> Add a shift
                        </button>
                      </li>
                    )}
                  </ul>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      {editing && (
        <p className={`border-t px-5 py-3 text-sm text-muted-foreground ${team.hours.length ? "max-lg:hidden" : ""}`}>
          <span className="max-lg:hidden">
            Click or drag across an empty time to add a shift. Drag a shift to move it, or its ends to change
            the times.{" "}
          </span>
          {!team.hours.length && (
            <>
              <Link href="/app/settings" className="font-semibold text-foreground underline underline-offset-4">
                Add your opening hours
              </Link>{" "}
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

function Shift({
  team,
  places,
  warned,
  when,
  day,
  editing,
}: {
  team: RotaTeam;
  places: PlacedShift[];
  /** Shifts that break a rule for whoever is on them. */
  warned: Set<string>;
  when: string;
  day: string;
  editing?: Editing;
}) {
  const [{ id, skillId }] = places;
  const people = places
    .filter(({ staffId }) => staffId)
    .map(({ id, staffId }) => ({
      id,
      staffId,
      name: team.staff.find((person) => person.id === staffId)?.name ?? "Removed",
    }))
    // Anyone with a warning first, so they're never hidden in "more".
    .sort((a, b) => Number(warned.has(b.id)) - Number(warned.has(a.id)) || a.name.localeCompare(b.name));
  const empty = places.length - people.length;
  const extra = people.length - MOST_NAMES;
  const shown = extra > 1 ? people.slice(0, MOST_NAMES) : people;
  const fits = places.map(({ id }) => editing?.fits?.get(id));
  const fit = fits.includes("on") ? "on" : fits[0];
  // Grey, for whoever is held and already working then. The skill's name is still there.
  const colour = fit === "busy" ? "bg-muted text-muted-foreground" : colourOf(team, skillId);
  const landed = (id: Id) => (editing?.landed.has(id) ? "landed" : "");
  const tag = "flex min-h-7.5 max-w-full items-center gap-1 rounded-lg px-2.5 text-[0.9375rem] leading-tight font-semibold";
  const contents = (
    <>
      <span className="w-full min-w-0 px-1.5 pt-0.5 text-sm leading-tight wrap-anywhere">
        <strong className="font-semibold">{skillName(team, skillId)}</strong>
        <span className="sr-only"> on {day},</span>{" "}
        <span className="whitespace-nowrap">{when}</span>
      </span>
      {empty > 0 && (
        <span
          className={`hatch text-foreground ${tag} ${places.some(({ id, staffId }) => !staffId && landed(id)) ? "landed" : ""}`}
        >
          {empty === 1 ? "Nobody yet" : `${empty} places empty`}
        </span>
      )}
      {shown.map(({ id, staffId, name }) => (
        <span
          key={id}
          data-place={id}
          className={`${tag} ${landed(id)} ${
            editing?.person === staffId
              ? "bg-primary text-primary-foreground"
              : `bg-background ${fit === "busy" ? "" : "text-foreground"}`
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
      ))}
      {extra > 1 && <span className="px-1.5 text-sm font-semibold">and {extra} more</span>}
    </>
  );
  const look = `flex min-w-0 flex-1 flex-wrap content-start items-center gap-1 rounded-xl p-1 text-left ${colour}`;
  if (!editing) return <div className={look}>{contents}</div>;
  return (
    <button
      type="button"
      data-shift={id}
      onClick={(event) => editing.onShift(id, event)}
      className={`group relative cursor-pointer ${look} ${
        editing.person ? "" : "lg:cursor-grab"
      } ${editing.moving === id ? "opacity-40" : ""}`}
    >
      {contents}
      {fit === "busy" && <span className="sr-only">, already working then</span>}
      {fit === "warned" && (
        <span className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-shift-yellow text-xs font-bold text-foreground ring-2 ring-background">
          <span aria-hidden="true">!</span>
          <span className="sr-only">, would break a rule</span>
        </span>
      )}
      {!editing.person &&
        ["left-0", "right-0"].map((side) => (
          <span
            key={side}
            aria-hidden="true"
            className={`absolute inset-y-0 flex w-1.75 cursor-ew-resize items-center justify-center max-lg:hidden ${side}`}
          >
            <span className="h-4 w-0.75 rounded-full bg-current opacity-0 transition-opacity group-hover:opacity-60" />
          </span>
        ))}
    </button>
  );
}
