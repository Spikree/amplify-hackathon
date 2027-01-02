"use client";

import { useId } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/app/App";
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { Person, Team } from "@/server/team";
import { hoursInput, Problem, TextField } from "./parts";
import { TimeAway } from "./TimeAway";
import { useSave } from "./useSave";
import { asHours } from "./words";

/** The side panel for adding someone, or changing the person passed in. */
export function PersonSheet({
  person,
  team,
  onClose,
}: {
  person?: Person;
  team: Team;
  onClose: () => void;
}) {
  const { actions } = useApp();
  const { busy, problem, save } = useSave();
  const has = new Set(person?.staff_skills.map(({ skill_id }) => skill_id));
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="sm:max-w-lg">
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const name = String(form.get("name"));
            save(
              () =>
                actions.savePerson({
                  id: person?.id,
                  name,
                  phone: String(form.get("phone")),
                  email: String(form.get("email")),
                  agreed: form.has("agreed"),
                  weekHours: Number(form.get("week")),
                  skillIds: form.getAll("skills").map(String),
                }),
              () => {
                toast.success(person ? `${name} saved` : `${name} added`);
                onClose();
              },
            );
          }}
        >
          <SheetHeader className="border-b">
            <SheetTitle>{person ? "Edit person" : "Add person"}</SheetTitle>
            <SheetDescription>Only managers of this team can see these details.</SheetDescription>
          </SheetHeader>
          <FieldGroup className="flex-1 overflow-y-auto p-6">
            <TextField
              label="Name"
              name="name"
              required
              maxLength={80}
              defaultValue={person?.display_name}
            />
            <TextField
              {...hoursInput}
              label="Weekly limit (hours)"
              name="week"
              max={168}
              defaultValue={asHours(person?.max_week_minutes ?? team.max_week_minutes)}
            />
            <TextField
              label="Phone (optional)"
              name="phone"
              type="tel"
              maxLength={30}
              defaultValue={person?.phone ?? ""}
            />
            <TextField
              label="Email (optional)"
              name="email"
              type="email"
              maxLength={254}
              defaultValue={person?.email ?? ""}
            />
            <Tick
              name="agreed"
              label="They’ve agreed to be contacted about covering shifts"
              defaultChecked={Boolean(person?.contact_agreed_at)}
            />
            {person && <TimeAway person={person} zone={team.timezone} />}
            {/* Last, because a team can have a lot of skills. */}
            <FieldSet>
              <FieldLegend variant="label">Skills</FieldLegend>
              {team.skills.length ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {team.skills.map(({ id, name }) => (
                    <Tick
                      key={id}
                      name="skills"
                      value={id}
                      label={name}
                      defaultChecked={has.has(id)}
                    />
                  ))}
                </div>
              ) : (
                <FieldDescription>
                  Add skills on the Skills page first, then choose them here.
                </FieldDescription>
              )}
            </FieldSet>
          </FieldGroup>
          <SheetFooter className="border-t">
            <Problem>{problem}</Problem>
            <Button type="submit" size="lg" disabled={busy}>
              {busy ? "Saving…" : person ? "Save changes" : "Add person"}
            </Button>
            <Button type="button" size="lg" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function Tick({
  label,
  ...input
}: {
  label: string;
  name: string;
  value?: string;
  defaultChecked: boolean;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} {...input} />
      <FieldLabel htmlFor={id} className="min-w-0 wrap-anywhere font-normal">
        {label}
      </FieldLabel>
    </Field>
  );
}
