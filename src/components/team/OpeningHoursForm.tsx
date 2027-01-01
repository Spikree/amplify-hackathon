"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useReady } from "@/components/useReady";
import { saveOpeningHours } from "@/lib/rota";
import { dayNames } from "@/rota/time";
import type { OpeningHours } from "@/rota/week";
import { Problem } from "./parts";
import { useSave } from "./useSave";

type Day = { kind: "open" | "always" | "closed"; opens: string; closes: string };
const usual: Day = { kind: "open", opens: "09:00", closes: "17:00" };

function startingDay(hours: OpeningHours[], index: number): Day {
  if (!hours.length) return usual;
  const saved = hours.find(({ weekday }) => weekday === index + 1);
  if (!saved) return { ...usual, kind: "closed" };
  const [opens, closes] = [saved.opens.slice(0, 5), saved.closes.slice(0, 5)];
  return opens === closes ? { ...usual, kind: "always" } : { kind: "open", opens, closes };
}

export function OpeningHoursForm({ hours }: { hours: OpeningHours[] }) {
  const ready = useReady();
  const { busy, problem, save } = useSave();
  const [days, setDays] = useState(() => dayNames.map((_, index) => startingDay(hours, index)));
  const change = (index: number, change: Partial<Day>) =>
    setDays((before) => before.with(index, { ...before[index], ...change }));

  return (
    <form
      className="p-5 sm:p-8"
      onSubmit={(event) => {
        event.preventDefault();
        save(
          () =>
            saveOpeningHours(
              days.map(({ kind, opens, closes }) =>
                kind === "closed"
                  ? null
                  : kind === "always"
                    ? { opens: "00:00", closes: "00:00" }
                    : { opens, closes },
              ),
            ),
          () => toast.success("Opening hours saved"),
        );
      }}
    >
      <fieldset
        disabled={!ready}
        // It's only for a moment, so don't fade it, or it would flicker each time the page opens.
        className={ready ? "min-w-0" : "min-w-0 [&_:disabled]:opacity-100! [&_:has(:disabled)]:opacity-100!"}
      >
        {!hours.length && (
          <p className="pb-5 text-muted-foreground">
            You haven’t saved any yet, so the rota isn’t checked against them.
          </p>
        )}
        <ul className="grid gap-5 sm:gap-3">
          {dayNames.map((name, index) => {
            const { kind, opens, closes } = days[index];
            return (
              <li key={name} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="w-full font-semibold sm:w-28">{name}</span>
                <NativeSelect
                  aria-label={name}
                  className="w-42"
                  value={kind}
                  onChange={(event) => change(index, { kind: event.target.value as Day["kind"] })}
                >
                  <NativeSelectOption value="open">Open</NativeSelectOption>
                  <NativeSelectOption value="always">Open 24 hours</NativeSelectOption>
                  <NativeSelectOption value="closed">Closed</NativeSelectOption>
                </NativeSelect>
                {kind === "open" && (
                  <span className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:gap-1.5">
                    <Input
                      type="time"
                      required
                      aria-label={`${name}: opens`}
                      className="w-36 max-sm:flex-1 max-sm:basis-30 max-sm:px-2.5"
                      value={opens}
                      onChange={(event) => change(index, { opens: event.target.value })}
                    />
                    to
                    <Input
                      type="time"
                      required
                      aria-label={`${name}: closes`}
                      className="w-36 max-sm:flex-1 max-sm:basis-30 max-sm:px-2.5"
                      value={closes}
                      onChange={(event) => change(index, { closes: event.target.value })}
                    />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <p className="pt-5 text-sm text-muted-foreground">
          If you close after midnight, enter that time, like 02:00.
        </p>
        <Problem>{problem}</Problem>
        <div className="flex flex-wrap gap-2 pt-6">
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save opening hours"}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setDays(dayNames.map(() => days[0]))}>
            Copy Monday to every day
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
