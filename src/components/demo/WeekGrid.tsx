import { useState } from "react";
import { dayOf, dayRange, days, shifts, team } from "@/demo/data";
import { chosenRepair, personById, type Session } from "@/demo/session";
import { hoursOf, inOrder, jobOf, list, shiftName, story } from "@/demo/words";
import { overlaps } from "@/solver/rules";
import type { StressRating } from "@/solver/stress";
import type { Change, Id, Shift } from "@/solver/types";
import { ratings as ratingLooks } from "./RatingMark";

const skillColour: Record<Id, string> = {
  keys: "bg-board-yellow text-apron",
  till: "bg-board-blue text-white",
  kitchen: "bg-board-green text-white",
};

const legend = [
  { skill: "keys", label: "Opening or closing (needs keys)" },
  { skill: "kitchen", label: "Kitchen" },
  { skill: "till", label: "Till" },
];

/** The chart runs from the first opening to the last closing. */
const OPEN = 7;
const CLOSE = 21;
const hourMarks = [7, 9, 11, 13, 15, 17, 19, 21];
const across = (hour: number) => `${((hour - OPEN) / (CLOSE - OPEN)) * 100}%`;
/** Which grid line a time falls on. The chart has two columns for every hour. */
const halfHour = (time: number, day: number) =>
  ((time - dayRange(day).start) / 3_600_000 - OPEN) * 2 + 1;

type Block = { start: number; end: number; skillId: Id; line: number; shifts: Shift[] };

/** Each day's shifts. People working the same hours share a block, and blocks never overlap. */
const week = days.map((name, day) => {
  const blocks: Block[] = [];
  const ends: number[] = [];
  const today = shifts.filter(({ start }) => dayOf(start) === day);
  for (const shift of today.toSorted((a, b) => a.start - b.start)) {
    const { start, end, skillId } = shift;
    const same = blocks.find((b) => b.start === start && b.end === end && b.skillId === skillId);
    if (same) {
      same.shifts.push(shift);
      continue;
    }
    const free = ends.findIndex((lineEnd) => lineEnd <= start);
    const line = free < 0 ? ends.length : free;
    ends[line] = end;
    blocks.push({ start, end, skillId, line, shifts: [shift] });
  }
  return { name, day, blocks, today };
});

export function WeekGrid({
  session,
  settled,
  day: shownDay,
  onDay,
  onPick,
  ratings,
}: {
  session: Session;
  settled: boolean;
  day: number;
  onDay: (day: number) => void;
  onPick: (staffId: Id, shiftId?: Id) => void;
  /** Stress test results so far, by `ratingKey`. Given only while testing. */
  ratings?: ReadonlyMap<string, StressRating>;
}) {
  const { incident } = session;
  const repair = settled && incident ? chosenRepair(incident) : undefined;
  const owner = new Map(session.assignments.map(({ shiftId, staffId }) => [shiftId, staffId]));
  const moves = new Map(repair?.changes.map((change) => [change.shiftId, change]));
  const stepOf = new Map(repair && inOrder(repair).map(({ shiftId }, i) => [shiftId, i + 1]));

  const [wholeWeek, setWholeWeek] = useState(false);

  /** Set only while results are on show, not while one of them is playing. */
  const rated = incident ? undefined : ratings;
  function look(shift: Shift) {
    const usual = owner.get(shift.id);
    const move = moves.get(shift.id);
    const out =
      usual !== undefined &&
      !!incident?.absences.some((a) => a.staffId === usual && overlaps(a.range, shift));
    const given = repair?.uncoveredShiftIds.includes(shift.id) ?? false;
    const empty = usual === undefined || given || (out && !move);
    return { usual, move, empty, who: empty ? undefined : (move?.to ?? usual) };
  }

  return (
    <div>
      {rated ? <HowToReadRatings /> : <Story session={session} settled={settled} />}

      <div className="flex gap-1 pb-3 lg:hidden" role="group" aria-label="Day to show">
        {week.map(({ name, day, today }) => {
          const broken = today.some(
            ({ id }) => rated?.get(ratingKey(owner.get(id), day)) === "breaks",
          );
          const trouble = today.some((shift) => look(shift).empty);
          return (
            <button
              key={name}
              type="button"
              aria-pressed={day === shownDay}
              aria-label={
                broken ? `${name}, has a gap with no backup` : trouble ? `${name}, a shift needs cover` : name
              }
              onClick={() => onDay(day)}
              className={`min-h-11 flex-1 cursor-pointer rounded-md text-base font-bold ${
                day === shownDay ? "bg-apron text-white" : "hover:bg-counter"
              }`}
            >
              {name.slice(0, 3)}
              {broken ? (
                <span aria-hidden="true">✕</span>
              ) : (
                trouble && <span aria-hidden="true">!</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="lg:pl-14">
        <div aria-hidden="true" className="relative h-7 text-sm text-apron-soft">
          {hourMarks.map((hour, i) => (
            <span
              key={hour}
              style={{ left: across(hour) }}
              className={`absolute whitespace-nowrap first:translate-x-0 last:-translate-x-full ${
                i % 2 && hour !== CLOSE ? "hidden sm:block" : ""
              } ${hour === 19 ? "max-sm:hidden" : ""} -translate-x-1/2`}
            >
              {`${hour % 12 || 12}${hour < 12 ? "am" : "pm"}`}
            </span>
          ))}
        </div>
      </div>

      <ul>
        {week.map(({ name, day, blocks, today }) => {
          const changed = today.some((shift) => moves.has(shift.id) || look(shift).empty);
          const folded = repair !== undefined && !changed && !wholeWeek;
          return (
            <li
              key={name}
              className={`border-t border-apron/20 py-1.5 lg:flex ${day === shownDay ? "" : "max-lg:hidden"}`}
            >
              <p className={`hidden w-14 shrink-0 pt-1 lg:block ${folded ? "text-apron-soft" : "font-bold"}`}>
                {name.slice(0, 3)}
              </p>
              {folded && <p className="pt-1 text-apron-soft max-lg:hidden">No changes</p>}
              <ul
                className={`shift-lines relative flex-1 gap-y-1 ${folded ? "lg:hidden" : ""}`}
              >
                {hourMarks.map((hour) => (
                  <li
                    key={hour}
                    aria-hidden="true"
                    style={{ left: across(hour) }}
                    className="absolute -inset-y-1.5 w-px bg-apron/10"
                  />
                ))}
                {blocks.map((block) => {
                  const states = block.shifts.map((shift) => ({ shift, ...look(shift) }));
                  const quiet = repair && states.every(({ move, empty }) => !move && !empty);
                  return (
                    <li
                      key={block.shifts[0].id}
                      style={{
                        gridRow: block.line + 1,
                        gridColumn: `${halfHour(block.start, day)} / ${halfHour(block.end, day)}`,
                      }}
                      className={`relative mx-px flex flex-wrap content-center items-center gap-1 rounded-md p-1 ${
                        quiet || rated ? "bg-[#eef0f3] text-apron-soft" : skillColour[block.skillId]
                      }`}
                    >
                      <span className="w-full px-1 text-sm leading-tight sm:w-auto sm:min-w-15">
                        {jobOf(block.shifts[0])}
                      </span>
                      {states.map((state) => (
                        <NameTag
                          key={state.shift.id}
                          {...state}
                          day={name}
                          step={stepOf.get(state.shift.id)}
                          rating={rated?.get(ratingKey(state.usual, day))}
                          quiet={!!repair}
                          onPick={onPick}
                        />
                      ))}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
      {repair && (
        <button
          type="button"
          aria-pressed={wholeWeek}
          onClick={() => setWholeWeek(!wholeWeek)}
          className="mb-4 hidden min-h-11 cursor-pointer rounded-lg px-3 text-base font-bold underline underline-offset-4 hover:decoration-2 lg:block"
        >
          {wholeWeek ? "Show only what changed" : "Show the whole week"}
        </button>
      )}

      {!ratings && <div className="border-t border-apron/20 pt-4">
        <p className="font-bold">The team</p>
        <ul className="flex flex-wrap gap-2 pt-2">
          {team.map(({ id, name }) => {
            const extra = session.volunteerDays[id].toSorted().map((day) => days[day].slice(0, 3));
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => onPick(id)}
                  aria-label={`${name}: mark as out, or up for extra shifts`}
                  className="min-h-11 cursor-pointer rounded-lg border-2 border-apron/25 px-3 text-base font-bold hover:border-apron"
                >
                  {name}
                  {extra.length > 0 && (
                    <span className="font-normal text-apron-soft"> up for extra {list(extra)}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>}
    </div>
  );
}

/** Someone's result covers every shift they start that day. */
export const ratingKey = (staffId: Id | undefined, day: number) => `${staffId} ${days[day]}`;

function HowToReadRatings() {
  return (
    <div className="pb-5">
      <p className="text-xl font-bold">What if one person was out?</p>
      <p>
        Each name shows what would happen if they couldn’t come in that day. A weak spot is a gap in
        the rota, not in the person.
      </p>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 pt-2 text-base">
        {(["safe", "fragile", "breaks"] as const).map((rating) => (
          <li key={rating} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`grid size-6 place-items-center rounded text-sm font-bold ${ratingLooks[rating].colour}`}
            >
              {ratingLooks[rating].sign}
            </span>
            {ratingLooks[rating].words}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Who is working a shift. When someone new covers it, their name slides in over the gap. */
function NameTag({
  shift,
  usual,
  move,
  empty,
  who,
  day,
  step,
  rating,
  quiet,
  onPick,
}: {
  shift: Shift;
  usual?: Id;
  move?: Change;
  empty: boolean;
  who?: Id;
  day: string;
  step?: number;
  rating?: StressRating;
  /** Fades anyone the repair doesn't touch. */
  quiet: boolean;
  onPick: (staffId: Id, shiftId: Id) => void;
}) {
  const was = move?.from ?? usual;
  const wasName = was && personById(was).name;
  const name = who ? personById(who).name : "Nobody";
  return (
    <button
      type="button"
      disabled={!who || !!move}
      onClick={() => who && onPick(who, shift.id)}
      aria-label={`${name}, ${day}, ${jobOf(shift).toLowerCase()}, ${hoursOf(shift)}${
        empty ? ", needs cover" : ""
      }${move && wasName ? `, was ${wasName}’s` : ""}${rating ? `. ${ratingLooks[rating].words}` : ""}`}
      className={`cursor-pointer overflow-hidden rounded text-left text-base leading-tight disabled:cursor-default ${
        move ? "bg-board-red" : ""
      }`}
    >
      <span
        key={who ?? "nobody"}
        className={`flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded px-2 lg:min-h-7 ${
          empty
            ? "bg-board-red text-white ring-2 ring-inset ring-white"
            : move
              ? "step-in bg-apron text-white"
              : rating
                ? `font-bold ${rating === "safe" ? "bg-white text-apron" : ratingLooks[rating].colour}`
                : quiet
                ? "bg-white text-apron-soft"
                : "bg-white font-bold text-apron hover:bg-counter"
        }`}
      >
        {step && (
          <span className="grid size-5 shrink-0 place-items-center rounded-full bg-white text-sm font-bold text-apron">
            {step}
          </span>
        )}
        {rating && <span aria-hidden="true">{ratingLooks[rating].sign}</span>}
        {move || empty ? <strong>{name}</strong> : name}
        {(move || empty) && wasName && (
          <span className="hidden text-sm sm:inline">
            {empty ? `${wasName}’s out` : `was ${wasName}`}
          </span>
        )}
      </span>
    </button>
  );
}

/** Ties a sentence in the story to the shift that moved. */
function Step({ n, className = "" }: { n: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-7 shrink-0 place-items-center rounded-full border-2 border-white bg-apron text-sm font-bold text-white ${className}`}
    >
      {n}
    </span>
  );
}

/** Says in words what the chart is showing: how to read it, then what went wrong and what fixes it. */
function Story({ session: { incident }, settled }: { session: Session; settled: boolean }) {
  if (!incident)
    return (
      <div className="pb-5">
        <p className="text-xl font-bold">Who’s working this week</p>
        <p>Each block is a shift, with the names of who’s working it. Tap a name to mark them as out.</p>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 pt-2 text-base">
          {legend.map(({ skill, label }) => (
            <li key={skill} className="flex items-center gap-2">
              <span aria-hidden="true" className={`size-4 rounded ${skillColour[skill]}`} />
              {label}
            </li>
          ))}
        </ul>
      </div>
    );

  const repair = settled ? chosenRepair(incident) : undefined;
  const out = [...new Set(incident.absences.map(({ staffId }) => personById(staffId).name))];
  const outDays = [
    ...new Set(incident.absences.map(({ range }) => dayOf(range.start))),
  ].map((day) => days[Math.max(0, day)]);
  const oneDay = incident.absences.every(
    ({ range }) => dayOf(range.end - 1) === dayOf(range.start),
  );
  return (
    <div className="pb-5">
      <p className="text-xl font-bold">
        {list(out)} can’t come in{oneDay ? ` on ${list(outDays)}` : ""}.
        {repair && (repair.changes.length === 0
            ? " Nobody can cover."
            : repair.uncoveredShiftIds.length > 0
              ? " Here’s what can be fixed:"
              : " Here’s the fix:")}
      </p>
      {repair && (
        <ol className="flex flex-col gap-1.5 pt-2">
          {story(repair).map(({ shiftId, text }, i) => (
            <li key={shiftId} className="flex items-center gap-2.5">
              <Step n={i + 1} />
              {text}
            </li>
          ))}
          {repair.uncoveredShiftIds.map((id) => (
            <li key={id} className="font-bold text-board-red-deep">
              Still empty: {shiftName(id)}.
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
