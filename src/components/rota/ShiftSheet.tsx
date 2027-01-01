"use client";

import { Search, UserRoundSearch, UserRoundX } from "lucide-react";
import { useId, useState } from "react";
import { NeedList, type Need } from "@/components/repair/CallOff";
import { Problem, TextField } from "@/components/team/parts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  asPlace,
  fitRank,
  issuesWith,
  minutesByPerson,
  refusalOf,
  removeAll,
  skillChoices,
  writeShift,
  type Change,
  type Issue,
  type Place,
  type Week,
} from "@/rota/edit";
import { DAY, dayNames, minutesOf, timeInput } from "@/rota/time";
import { inHours, openSlot, skillNames, skillsMissing } from "@/rota/week";
import type { Id } from "@/solver/types";

/** Search only appears once a list is longer than this. */
const LONG_LIST = 10;

/** The days a new shift is wanted, with anything else that's known about it. */
export type NewShift = {
  days: number[];
  from?: number;
  to?: number;
  staffId?: Id;
  skillIds?: Id[];
  /** It starts empty, and then the app finds someone for it. */
  cover?: boolean;
};

/** A choice that fills in when it's picked. */
const pill =
  "relative cursor-pointer rounded-full bg-secondary text-sm font-semibold transition-colors hover:bg-foreground/15 has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring";

/** The side panel for adding shifts, or changing every place on the shift passed in. */
export function ShiftSheet({
  now,
  places,
  start: slot,
  onSave,
  onSaveAndCover,
  onOut,
  onFindCover,
  needs,
  onNeed,
  onClose,
}: {
  now: Week;
  places?: Place[];
  /** Roughly what a new shift is. */
  start?: NewShift;
  onSave: (changes: Change[], words: string) => void;
  /** Saves new shifts with nobody on them, then finds someone. */
  onSaveAndCover: (changes: Change[]) => void;
  /** Someone on this shift can't come in. Left out if there's nobody on it, or it has started. */
  onOut?: () => void;
  /** Finds someone for any place that nobody can work. Left out if there aren't any, or it has started. */
  onFindCover?: () => void;
  /** Whoever is out for this shift. */
  needs: Need[];
  /** One of them can come in after all. */
  onNeed: (need: Need) => void;
  onClose: () => void;
}) {
  const { team } = now;
  const cover = slot?.cover;
  const [problem, setProblem] = useState("");
  const [first] = places ?? [];
  const [days, setDays] = useState(first ? [first.day] : (slot?.days ?? [0]));
  const usual = team.hours.map(openSlot).find(({ day }) => day === days[0]);
  const [skillIds, setSkillIds] = useState(() => {
    if (first) return first.skillIds;
    const choices = skillChoices(team, slot?.staffId);
    const usual = choices.filter(({ id }) => slot?.skillIds?.includes(id));
    return (usual.length ? usual : choices.slice(0, 1)).map(({ id }) => id);
  });
  const [start, setStart] = useState(timeInput(first?.from ?? slot?.from ?? usual?.from ?? 540));
  const [end, setEnd] = useState(timeInput(first?.to ?? slot?.to ?? usual?.to ?? 1020));
  const [staffIds, setStaffIds] = useState(
    () => new Set(places ? places.flatMap(({ staffId }) => staffId ?? []) : (slot?.staffId ?? [])),
  );
  const wasEmpty = places?.filter(({ staffId }) => !staffId).length ?? 0;
  const [empty, setEmpty] = useState(String(wasEmpty));
  /** Whoever has been put in a place that was empty. */
  const [filling, setFilling] = useState<Set<Id>>(new Set());
  /** Someone new takes an empty place if there is one, and leaves it empty again if they're unticked. */
  function choose(staffId: Id, on: boolean) {
    const next = new Set(staffIds);
    const filled = new Set(filling);
    if (on) next.add(staffId);
    else next.delete(staffId);
    setStaffIds(next);
    const isNew = !places?.some((place) => place.staffId === staffId);
    if (on && isNew && filling.size < wasEmpty && Number(empty) > 0) {
      filled.add(staffId);
      setEmpty(String(Number(empty) - 1));
    } else if (!on && filled.delete(staffId)) setEmpty(String(Number(empty) + 1));
    setFilling(filled);
  }
  const pickDay = (day: number, on: boolean) =>
    setDays(places ? [day] : on ? [...days, day] : days.filter((other) => other !== day));
  const from = minutesOf(start);
  // By the start time or before it means the next day.
  const to = minutesOf(end) + (minutesOf(end) > from ? 0 : DAY);

  /** The changes to save, or why they can't be. */
  function finish(empty: number): Change[] | string {
    if (!days.length) return "Choose at least one day.";
    if (!skillIds.length) return "Choose at least one skill.";
    if (start === end) return "Enter different start and finish times.";
    // Someone who has left the team can't be put on it again.
    const chosen = team.staff.flatMap(({ id }) => (staffIds.has(id) ? id : []));
    if (!chosen.length && !empty) return "Choose someone, or add an empty place.";
    const spare = places ? [] : now.shifts.filter(({ week, staffId }) => week === now.week && !staffId).map(asPlace);
    const changes = writeShift({ places, days, skillIds, from, to, staffIds: chosen, empty, spare });
    return refusalOf(issuesWith(now, changes)) ?? changes;
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="sm:max-w-lg">
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            const changes = finish(cover ? 1 : Number(empty));
            if (typeof changes === "string") return setProblem(changes);
            if (cover) onSaveAndCover(changes);
            else
              onSave(changes, places ? "Shift saved." : days.length === 1 ? "Shift added." : `Added on ${days.length} days.`);
            onClose();
          }}
        >
          <SheetHeader className="border-b">
            <SheetTitle>{places ? "Change shift" : cover ? "Find cover" : "Add shifts"}</SheetTitle>
            <SheetDescription>
              {places
                ? "This changes everyone on it."
                : cover
                  ? "Check what’s needed, then see who can do it."
                  : "One shift, on as many days as you like."}
            </SheetDescription>
          </SheetHeader>
          <FieldGroup className="flex-1 overflow-y-auto p-6">
            {needs.length > 0 && (
              <section aria-label="Who’s out" className="rounded-2xl bg-muted px-4 pt-3 pb-1">
                <h3 className="font-semibold">Who’s out</h3>
                <NeedList
                  needs={needs}
                  onPick={(need) => {
                    onClose();
                    onNeed(need);
                  }}
                />
              </section>
            )}
            <FieldSet>
              <FieldLegend variant="label">Skills needed</FieldLegend>
              <FieldDescription>
                {cover
                  ? "Whoever covers needs all of these."
                  : "The people on it need these between them. Nobody has to have them all."}
              </FieldDescription>
              {/* A team can have a lot of skills. The space around them is for the focus ring. */}
              <div className="-m-1 flex max-h-44 flex-wrap gap-1.5 overflow-y-auto p-1">
                {team.skills.map(({ id, name }) => (
                  <label key={id} className={`max-w-full px-4 py-2.5 leading-snug wrap-anywhere ${pill}`}>
                    <input
                      type="checkbox"
                      className="absolute inset-0 cursor-pointer opacity-0"
                      checked={skillIds.includes(id)}
                      onChange={(event) =>
                        setSkillIds(event.target.checked ? [...skillIds, id] : skillIds.filter((other) => other !== id))
                      }
                    />
                    {name}
                  </label>
                ))}
              </div>
            </FieldSet>
            <FieldSet>
              <FieldLegend variant="label">{places ? "Day" : "Days"}</FieldLegend>
              <div className="flex gap-1">
                {dayNames.map((name, day) => (
                  <label
                    key={name}
                    className={`grid h-11 min-w-0 flex-1 place-items-center ${pill}`}
                  >
                    <input
                      type={places ? "radio" : "checkbox"}
                      name="day"
                      aria-label={name}
                      className="sr-only"
                      checked={days.includes(day)}
                      onChange={(event) => pickDay(day, event.target.checked)}
                    />
                    {name.slice(0, 3)}
                  </label>
                ))}
              </div>
            </FieldSet>
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Starts" type="time" required value={start} onChange={(e) => setStart(e.target.value)} />
              <TextField
                label="Finishes"
                type="time"
                required
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                hint={end && end < start ? "The next day" : undefined}
              />
            </div>
            {!cover && (
              <>
                <People
                  now={now}
                  // How this shift would suit someone, if it was all they had on it.
                  check={(staffId) =>
                    start && end && start !== end
                      ? issuesWith(now, [
                          ...removeAll(places ?? []),
                          ...days.map((day) => ({
                            before: null,
                            after: { id: `day ${day}`, skillIds, staffId, day, from, to },
                          })),
                        ])
                      : []
                  }
                  skillIds={skillIds}
                  chosen={staffIds}
                  onChange={choose}
                />
                <TextField
                  label="Empty places to fill later"
                  type="number"
                  inputMode="numeric"
                  required
                  min={0}
                  max={50}
                  value={empty}
                  onChange={(event) => setEmpty(event.target.value)}
                />
              </>
            )}
          </FieldGroup>
          <SheetFooter className="border-t">
            <Problem>{problem}</Problem>
            <Button type="submit" size="lg">
              {places ? "Save changes" : cover ? "Find cover" : "Add shifts"}
            </Button>
            {(onOut || onFindCover) && (
              <div className="flex gap-2 *:min-w-0 *:flex-1 *:px-3">
                {onOut && (
                  <Button
                    type="button"
                    size="lg"
                    variant="secondary"
                    onClick={() => {
                      onClose();
                      onOut();
                    }}
                  >
                    <UserRoundX /> Someone’s out
                  </Button>
                )}
                {onFindCover && (
                  <Button
                    type="button"
                    size="lg"
                    variant="secondary"
                    onClick={() => {
                      onClose();
                      onFindCover();
                    }}
                  >
                    <UserRoundSearch /> Find cover
                  </Button>
                )}
              </div>
            )}
            {places ? (
              <Button
                type="button"
                size="lg"
                variant="secondary"
                onClick={() => {
                  onSave(removeAll(places), "Shift removed.");
                  onClose();
                }}
              >
                Remove shift
              </Button>
            ) : (
              <Button type="button" size="lg" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
            )}
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

/** Who to put on the shift. Whoever suits it best comes first, and nobody is ruled out. */
function People({
  now: week,
  check,
  skillIds,
  chosen,
  onChange,
}: {
  now: Week;
  check: (staffId: Id) => Issue[];
  /** What the shift needs. */
  skillIds: Id[];
  chosen: Set<Id>;
  onChange: (staffId: Id, on: boolean) => void;
}) {
  const { team } = week;
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const minutes = minutesByPerson(week);
  const shown = team.staff
    .filter(({ name }) => name.toLowerCase().includes(wanted))
    .map((person) => {
      const issues = check(person.id);
      const brings = skillIds.length > 1 ? person.skillIds.filter((id) => skillIds.includes(id)) : [];
      const over = issues.some(({ rule }) => rule === "MAX_HOURS");
      return {
        ...person,
        rank: fitRank(issues),
        notes: [
          ...(brings.length ? [`Has ${skillNames(team, brings)}`] : []),
          ...new Set(issues.map(({ rule, note }) => (rule === "MAX_HOURS" ? `${note} with this` : note))),
          ...(over ? [] : [`${inHours(minutes.get(person.id) ?? 0)} of ${inHours(person.maxWeekMinutes)} hours`]),
        ],
      };
    })
    .sort((a, b) => b.rank - a.rank);

  const missing = skillsMissing(team, skillIds, [...chosen]);
  return (
    <FieldSet>
      <FieldLegend variant="label">Who’s working</FieldLegend>
      {/* With one skill, the note beside each name says enough. */}
      {skillIds.length > 1 && chosen.size > 0 && missing.length > 0 && (
        <FieldDescription role="status">Nobody you’ve picked has {skillNames(team, missing, "or")}.</FieldDescription>
      )}
      {team.staff.length > LONG_LIST && (
        <div className="relative -mt-3">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search people"
            placeholder="Search people"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            // Enter would save the whole shift.
            onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
            className="rounded-full border-transparent bg-muted pl-11"
          />
        </div>
      )}
      {team.staff.length === 0 && (
        <FieldDescription>
          Nobody on your team yet. Add empty places now, and people on the Staff page.
        </FieldDescription>
      )}
      {shown.length > 0 ? (
        <ul className="grid gap-1">
          {shown.map((person) => (
            <Choice
              key={person.id}
              name={person.name}
              notes={person.notes}
              checked={chosen.has(person.id)}
              onChange={(on) => onChange(person.id, on)}
            />
          ))}
        </ul>
      ) : (
        team.staff.length > 0 && <FieldDescription>Nobody matches. Try another name.</FieldDescription>
      )}
    </FieldSet>
  );
}

function Choice({
  name,
  notes,
  checked,
  onChange,
}: {
  name: string;
  notes: string[];
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <li className="flex items-center gap-3 rounded-2xl px-3 hover:bg-accent">
      <Checkbox id={id} checked={checked} onCheckedChange={(on) => onChange(on === true)} aria-describedby={`${id}-notes`} />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-baseline justify-between gap-x-3 py-2.5">
        <span className="min-w-0 font-semibold wrap-anywhere">{name}</span>
        <span id={`${id}-notes`} aria-hidden="true" className="text-sm text-muted-foreground">
          {notes.join(", ")}
        </span>
      </label>
    </li>
  );
}
