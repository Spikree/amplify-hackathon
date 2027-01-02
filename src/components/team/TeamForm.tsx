"use client";

import { useId, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { TeamInput } from "@/lib/team";
import type { SaveResult } from "@/server/save";
import type { Team } from "@/server/team";
import { hoursInput, Problem, TextField } from "./parts";
import { useSave } from "./useSave";
import { asHours } from "./words";

const never = () => () => {};
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Sets up a new team, or changes the one passed in. `zones` comes from the server. */
export function TeamForm({
  team,
  zones,
  change,
}: {
  team?: Team;
  zones: string[];
  /** Saves it. */
  change: (input: TeamInput) => Promise<SaveResult>;
}) {
  const { busy, problem, save } = useSave();
  const zoneId = useId();
  const aheadId = useId();
  const here = useSyncExternalStore(never, browserZone, () => "Europe/London");
  const zone = team?.timezone ?? (zones.includes(here) ? here : "Europe/London");

  return (
    <form
      className="p-5 sm:p-8"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const input = {
          name: String(form.get("name")),
          timezone: String(form.get("timezone")),
          restHours: Number(form.get("rest")),
          weekHours: Number(form.get("week")),
          weeksAhead: team && Number(form.get("ahead")),
        };
        save(
          () => change(input),
          () => team && toast.success("Settings saved"),
        );
      }}
    >
      <FieldGroup>
        <TextField label="Team name" name="name" required maxLength={80} defaultValue={team?.name} />
        <Field>
          <FieldLabel htmlFor={zoneId}>Time zone</FieldLabel>
          <NativeSelect key={zone} id={zoneId} name="timezone" defaultValue={zone} className="w-full">
            {zones.map((name) => (
              <NativeSelectOption key={name} value={name}>
                {name.replaceAll("_", " ")}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldDescription>So shifts stay right when the clocks change. It can’t be changed once your rota uses it.</FieldDescription>
        </Field>
        <div className="grid gap-6 sm:grid-cols-2">
          <TextField
            {...hoursInput}
            label="Rest between shifts (hours)"
            name="rest"
            max={24}
            defaultValue={asHours(team?.min_rest_minutes ?? 660)}
          />
          <TextField
            {...hoursInput}
            label="Weekly limit (hours)"
            name="week"
            max={168}
            defaultValue={asHours(team?.max_week_minutes ?? 2880)}
            hint="New staff start with this."
          />
        </div>
        {team && (
          <Field>
            <FieldLabel htmlFor={aheadId}>Shifts staff can see</FieldLabel>
            <NativeSelect id={aheadId} name="ahead" defaultValue={team.staff_weeks_ahead} className="w-full">
              {Array.from({ length: 13 }, (_, weeks) => (
                <NativeSelectOption key={weeks} value={weeks}>
                  {weeks === 0 ? "This week only" : `This week and the next ${weeks === 1 ? "week" : `${weeks} weeks`}`}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription>
              For anyone with a staff link. They see changes to their own shifts as soon as you make them.
            </FieldDescription>
          </Field>
        )}
        <Problem>{problem}</Problem>
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : team ? "Save changes" : "Create team"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
