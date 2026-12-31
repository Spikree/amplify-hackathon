import { TriangleAlert } from "lucide-react";
import type { CSSProperties } from "react";
import { Tray } from "@/components/Tray";
import { addDays, clock, dayNames, hoursWords } from "@/rota/time";
import {
  chartHours,
  intoLines,
  openSlot,
  type PlacedShift,
  type Problem,
  type RotaTeam,
  type Slot,
} from "@/rota/week";

/** A skill keeps its colour all week. Its name is always there too, because colours run out. */
const colours = [
  "bg-shift-yellow",
  "bg-shift-blue text-white",
  "bg-shift-green text-white",
  "bg-shift-orange",
  "bg-shift-purple text-white",
  "bg-shift-sky",
];

/** The most names on one shift before the rest become a number. */
const MOST_NAMES = 12;
/** The chart has a column for every 15 minutes. */
const COLUMN = 15;

type Item = Slot & { shift?: PlacedShift };

/**
 * How wide an hour has to be, in rem, for the shortest shift to fit a name and the shortest gap
 * to say "Nobody". Past what the screen has room for, the chart scrolls sideways.
 */
function hourWidth(shifts: Slot[], gaps: { from: number; to: number }[]) {
  const shortest = (slots: { from: number; to: number }[]) =>
    Math.min(...slots.map(({ from, to }) => (to - from) / 60));
  return Math.min(8.75, Math.max(3.25, 8.75 / shortest(shifts), 4.25 / shortest(gaps)));
}

/**
 * The week, with days down the side and time across the top. Phones show one day at a time, as
 * a list, because the bars would be too narrow to read.
 */
export function WeekChart({
  team,
  week,
  shifts,
  problems,
  today,
  day: shownDay,
  onDay,
  onPick,
  onGap,
}: {
  team: RotaTeam;
  week: string;
  shifts: PlacedShift[];
  problems: Problem[];
  today?: number;
  day: number;
  onDay: (day: number) => void;
  /** Left out for a week that's over. */
  onPick?: (shiftId: string) => void;
  onGap: (gap: Slot) => void;
}) {
  const { from, to } = chartHours(shifts, team.hours);
  const across = (minutes: number) => `${((minutes / 60 - from) / (to - from)) * 100}%`;
  const column = (minutes: number) => Math.round((minutes - from * 60) / COLUMN) + 1;
  const hour = hourWidth(shifts, problems.flatMap(({ gap }) => gap ?? []));
  const step = to - from > 24 ? 4 : to - from > 16 ? 3 : 2;
  const marks = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

  const names = new Map(team.staff.map(({ id, name }) => [id, name]));
  const skills = new Map(team.skills.map(({ id, name }, i) => [id, { name, colour: colours[i % colours.length] }]));
  const warned = new Set(
    problems.flatMap(({ kind, shiftId }) => (shiftId && kind !== "empty" ? shiftId : [])),
  );

  return (
    <Tray>
      <div className="flex gap-1 p-3 pb-0 lg:hidden" role="group" aria-label="Day to show">
        {dayNames.map((name, day) => {
          const trouble = problems.some(({ days }) => days.includes(day));
          return (
            <button
              key={name}
              type="button"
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
      <div tabIndex={0} role="region" aria-label="The week" className="relative overflow-x-auto -outline-offset-3">
        <div
          className="p-4 max-lg:min-w-0! lg:p-5"
          style={{ minWidth: `${(to - from) * hour + 9.5}rem` }}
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
              const items: Item[] = [
                ...shifts.filter((shift) => shift.day === day).map((shift) => ({ ...shift, shift })),
                ...problems.flatMap(({ gap, days }) => (gap && days.includes(day) ? { day, ...gap } : [])),
              ];
              const blocks = intoLines(
                items,
                ({ shift, from, to }) => `${shift ? `${shift.skillId} ${shift.start} ${shift.end}` : "gap"} ${from} ${to}`,
              );
              return (
                <li
                  key={dayName}
                  className={`py-2 lg:flex lg:border-t ${day === shownDay ? "" : "max-lg:hidden"}`}
                >
                  <div className="shrink-0 pb-3 lg:sticky lg:left-0 lg:z-10 lg:w-28 lg:bg-background lg:pt-1 lg:pb-1">
                    <h2 className="font-semibold">
                      <span className="lg:hidden">{dayName}</span>
                      <span aria-hidden="true" className="max-lg:hidden">
                        {dayName.slice(0, 3)}
                      </span>
                      <span className="sr-only max-lg:hidden">{dayName}</span>{" "}
                      {Number(addDays(week, day).slice(8))}
                      {day === today && (
                        <span className="ml-1.5 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">
                          Today
                        </span>
                      )}
                    </h2>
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
                    className="relative flex min-h-10 flex-1 flex-col gap-1.5 lg:grid lg:content-start lg:gap-y-1"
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
                              className="absolute -inset-y-2 bg-muted max-lg:hidden"
                            />
                          ),
                      )}
                    {marks.map((hour) => (
                      <li
                        key={hour}
                        aria-hidden="true"
                        style={{ left: across(hour * 60) }}
                        className="absolute -inset-y-2 w-px bg-border max-lg:hidden"
                      />
                    ))}
                    {!blocks.length && (
                      <li className="relative self-center pl-3 text-muted-foreground max-lg:pl-0 lg:col-span-full">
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
                              onClick={() => onGap({ day, from: block.from, to: block.to })}
                              className="hatch flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center overflow-hidden rounded-xl p-1"
                            >
                              <span className="rounded-full bg-background px-1.5 py-0.5 text-sm font-semibold">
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
                            places={block.items.map((item) => item.shift!)}
                            skill={skills.get(shift.skillId)}
                            names={names}
                            warned={warned}
                            when={when}
                            day={dayName}
                            onPick={onPick}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Tray>
  );
}

function Shift({
  places,
  skill,
  names,
  warned,
  when,
  day,
  onPick,
}: {
  places: PlacedShift[];
  skill?: { name: string; colour: string };
  names: Map<string, string>;
  /** Shifts that break a rule for whoever is on them. */
  warned: Set<string>;
  when: string;
  day: string;
  onPick?: (shiftId: string) => void;
}) {
  const people = places
    .filter(({ staffId }) => staffId)
    .map(({ id, staffId }) => ({ id, name: names.get(staffId!) ?? "Removed" }))
    // Anyone with a warning first, so they're never hidden in "more".
    .sort((a, b) => Number(warned.has(b.id)) - Number(warned.has(a.id)) || a.name.localeCompare(b.name));
  const empty = places.length - people.length;
  const extra = people.length - MOST_NAMES;
  const shown = extra > 1 ? people.slice(0, MOST_NAMES) : people;
  const tag = "flex min-h-7.5 max-w-full items-center gap-1 rounded-lg px-2.5 text-[0.9375rem] leading-tight font-semibold text-foreground";
  const contents = (
    <>
      <span className="w-full min-w-0 px-1.5 pt-0.5 text-sm leading-tight wrap-anywhere">
        <strong className="font-semibold">{skill?.name ?? "Shift"}</strong>
        <span className="sr-only"> on {day},</span>{" "}
        <span className="whitespace-nowrap">{when}</span>
      </span>
      {empty > 0 && (
        <span className={`hatch ${tag}`}>{empty === 1 ? "Nobody yet" : `${empty} places empty`}</span>
      )}
      {shown.map(({ id, name }) => (
        <span key={id} className={`bg-background ${tag}`}>
          {warned.has(id) && (
            <TriangleAlert className="size-4 shrink-0 fill-shift-yellow" aria-label="Warning" strokeWidth={2} />
          )}
          <span className="truncate">{name}</span>
        </span>
      ))}
      {extra > 1 && <span className="px-1.5 text-sm font-semibold">and {extra} more</span>}
    </>
  );
  const look = `flex min-w-0 flex-1 flex-wrap content-start items-center gap-1 rounded-xl p-1 text-left ${skill?.colour ?? "bg-muted"}`;
  return onPick ? (
    <button type="button" onClick={() => onPick(places[0].id)} className={`cursor-pointer transition-opacity hover:opacity-85 ${look}`}>
      {contents}
    </button>
  ) : (
    <div className={look}>{contents}</div>
  );
}
