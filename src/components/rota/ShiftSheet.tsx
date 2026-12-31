"use client";

import { Search } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog, Problem, TextField } from "@/components/team/parts";
import { useSave } from "@/components/team/useSave";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { removeShift, saveShift } from "@/lib/rota";
import { asHours } from "@/components/team/words";
import { addDays, dayAt, dayNames, timeInput } from "@/rota/time";
import {
  openSlot,
  plannedMinutes,
  type PlacedShift,
  type RotaPerson,
  type RotaShift,
  type RotaTeam,
} from "@/rota/week";

/** Search only appears once a list is longer than this. */
const LONG_LIST = 10;

/** The days a new shift is wanted, and the times if they're known. */
export type NewSlot = { days: number[]; from?: number; to?: number };

/** The side panel for adding shifts, or changing every place on the shift passed in. */
export function ShiftSheet({
  team,
  week,
  shifts,
  places,
  slot,
  onClose,
}: {
  team: RotaTeam;
  week: string;
  shifts: RotaShift[];
  places?: PlacedShift[];
  /** Roughly when a new shift is wanted. */
  slot?: NewSlot;
  onClose: () => void;
}) {
  const { busy, problem, save } = useSave();
  const skillInput = useId();
  const [removing, setRemoving] = useState(false);
  const [first] = places ?? [];
  const [days, setDays] = useState(first ? [first.day] : (slot?.days ?? [0]));
  const usual = team.hours.map(openSlot).find(({ day }) => day === days[0]);
  const [skillId, setSkillId] = useState(first?.skillId ?? team.skills[0].id);
  const [start, setStart] = useState(timeInput(first?.from ?? slot?.from ?? usual?.from ?? 540));
  const [end, setEnd] = useState(timeInput(first?.to ?? slot?.to ?? usual?.to ?? 1020));
  const [staffIds, setStaffIds] = useState(
    () => new Set(places?.flatMap(({ staffId }) => staffId ?? [])),
  );
  const pickDay = (day: number, on: boolean) =>
    setDays(places ? [day] : on ? [...days, day] : days.filter((other) => other !== day));

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="sm:max-w-lg">
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            const empty = Number(new FormData(event.currentTarget).get("empty"));
            save(
              () =>
                saveShift({
                  week,
                  ids: places?.map(({ id }) => id),
                  days,
                  skillId,
                  start,
                  end,
                  // Someone who has left the team can't be saved again.
                  staffIds: team.staff.flatMap(({ id }) => (staffIds.has(id) ? id : [])),
                  empty,
                }),
              () => {
                const made = days.length;
                toast.success(places ? "Shift saved" : made === 1 ? "Shift added" : `Added on ${made} days`);
                onClose();
              },
            );
          }}
        >
          <SheetHeader className="border-b">
            <SheetTitle>{places ? "Change shift" : "Add shifts"}</SheetTitle>
            <SheetDescription>
              {places ? "This changes everyone on it." : "One shift, on as many days as you like."}
            </SheetDescription>
          </SheetHeader>
          <FieldGroup className="flex-1 overflow-y-auto p-6">
            <Field>
              <FieldLabel htmlFor={skillInput}>Skill needed</FieldLabel>
              <NativeSelect
                id={skillInput}
                className="w-full"
                value={skillId}
                onChange={(event) => setSkillId(event.target.value)}
              >
                {team.skills.map(({ id, name }) => (
                  <NativeSelectOption key={id} value={id}>
                    {name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <FieldSet>
              <FieldLegend variant="label">{places ? "Day" : "Days"}</FieldLegend>
              <div className="flex gap-1">
                {dayNames.map((name, day) => (
                  <label
                    key={name}
                    className="relative grid h-11 min-w-0 flex-1 cursor-pointer place-items-center rounded-full bg-secondary text-sm font-semibold transition-colors hover:bg-foreground/15 has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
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
            <People
              team={team}
              week={week}
              shifts={shifts}
              days={days}
              skillId={skillId}
              chosen={staffIds}
              onChange={setStaffIds}
            />
            <TextField
              label="Empty places to fill later"
              name="empty"
              type="number"
              inputMode="numeric"
              required
              min={0}
              max={50}
              defaultValue={places?.filter(({ staffId }) => !staffId).length ?? 0}
            />
          </FieldGroup>
          <SheetFooter className="border-t">
            <Problem>{problem}</Problem>
            <Button type="submit" size="lg" disabled={busy}>
              {busy ? "Saving…" : places ? "Save changes" : "Add shifts"}
            </Button>
            {places ? (
              <Button type="button" size="lg" variant="secondary" onClick={() => setRemoving(true)}>
                Remove shift
              </Button>
            ) : (
              <Button type="button" size="lg" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
            )}
          </SheetFooter>
        </form>
        {removing && places && (
          <ConfirmDialog
            title="Remove this shift?"
            description="It comes off the rota for everyone on it."
            confirm="Remove"
            change={() => removeShift(places.map(({ id }) => id))}
            onClose={(done) => {
              setRemoving(false);
              if (!done) return;
              toast.success("Shift removed");
              onClose();
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

/** Who to put on the shift. People with the skill come first, and nobody is ruled out. */
function People({
  team,
  week,
  shifts,
  days,
  skillId,
  chosen,
  onChange,
}: {
  team: RotaTeam;
  week: string;
  shifts: RotaShift[];
  days: number[];
  skillId: string;
  chosen: Set<string>;
  onChange: (chosen: Set<string>) => void;
}) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const able = ({ skillIds }: RotaPerson) => skillIds.includes(skillId);
  const shown = team.staff
    .filter(({ name }) => name.toLowerCase().includes(wanted))
    .sort((a, b) => Number(able(b)) - Number(able(a)));
  const dates = days.map((day) => addDays(week, day));
  const isAway = ({ away }: RotaPerson) =>
    away.some(({ start, end }) =>
      dates.some((date) => dayAt(start, team.zone) <= date && date < dayAt(end, team.zone)),
    );

  return (
    <FieldSet>
      <FieldLegend variant="label">Who’s working</FieldLegend>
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
              notes={[
                isAway(person) && "Away",
                !able(person) && "Doesn’t have this skill",
                `${asHours(plannedMinutes(shifts, person.id, week))} of ${asHours(person.maxWeekMinutes)} hours`,
              ]}
              checked={chosen.has(person.id)}
              onChange={(on) => {
                const next = new Set(chosen);
                if (on) next.add(person.id);
                else next.delete(person.id);
                onChange(next);
              }}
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
  notes: (string | false)[];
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
          {notes.filter(Boolean).join(", ")}
        </span>
      </label>
    </li>
  );
}
