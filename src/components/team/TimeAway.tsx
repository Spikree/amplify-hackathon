"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/components/app/App";
import { Button } from "@/components/ui/button";
import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field";
import { addDays, dateWords, dayAt, parseRange, rangeWords } from "@/rota/time";
import type { Person } from "@/server/team";
import { Problem, TextField } from "./parts";
import { useSave } from "./useSave";

/** "4 to 9 January 2027". The database saves the moment they're back, so the last day is before it. */
export function awayWords(during: string, zone: string) {
  const { start, end } = parseRange(during);
  return dateWords(dayAt(start, zone), addDays(dayAt(end, zone), -1));
}

/** "Monday 4 January, 9am to 5pm", for when they were marked as out. */
export const absenceWords = (during: string, zone: string) => rangeWords(parseRange(during), zone);

/** Days someone can't work. Each change is saved straight away, apart from the rest of the form. */
export function TimeAway({ person, zone }: { person: Person; zone: string }) {
  const { actions } = useApp();
  const { busy, problem, save } = useSave();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const name = person.display_name;
  const away = [
    ...person.staff_windows.map(({ id, during }) => ({
      id,
      words: awayWords(during, zone),
      remove: () => save(() => actions.removeTimeAway(id)),
    })),
    ...person.absences.map(({ id, during }) => ({
      id,
      words: `Out ${absenceWords(during, zone)}`,
      remove: () =>
        save(
          () => actions.cancelOut([id]),
          () => toast.success(`${name} is back on their shifts, apart from any that someone else has taken.`),
        ),
    })),
  ];

  function add() {
    save(
      () => actions.addTimeAway({ staffId: person.id, from, to: to || from }),
      ({ shifts }) => {
        toast.success(
          shifts
            ? `Time away added. ${name} is on ${shifts} ${shifts === 1 ? "shift" : "shifts"} then.`
            : "Time away added",
        );
        setFrom("");
        setTo("");
      },
    );
  }

  return (
    <FieldSet>
      <FieldLegend variant="label">Time away</FieldLegend>
      <div className="grid gap-4">
        {away.length > 0 && (
          <ul className="grid gap-2">
            {away.map(({ id, words, remove }) => (
              <li
                key={id}
                className="flex items-center justify-between gap-2 rounded-2xl bg-muted py-1 pr-1 pl-4 leading-snug"
              >
                {words}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={busy}
                  aria-label={`Remove time away, ${words}`}
                  onClick={remove}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="First day"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
          <TextField
            label="Last day"
            type="date"
            min={from}
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
        </div>
        <Problem>{problem}</Problem>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button type="button" variant="secondary" disabled={busy || !from} onClick={add}>
            Add time away
          </Button>
          <FieldDescription>No need to say why.</FieldDescription>
        </div>
      </div>
    </FieldSet>
  );
}
