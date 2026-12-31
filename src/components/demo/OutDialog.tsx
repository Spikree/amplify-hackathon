"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { dayOf, dayRange, days, weekRange } from "@/demo/data";
import { personById, shiftsLeft, type Absence, type Session } from "@/demo/session";
import { hoursOf, jobOf } from "@/demo/words";
import type { Id } from "@/solver/types";

type Length = "shift" | "day" | "week";
const lengths: { value: Length; label: string }[] = [
  { value: "shift", label: "One shift" },
  { value: "day", label: "All day" },
  { value: "week", label: "The rest of the week" },
];

export function OutDialog({
  session,
  staffId,
  shiftId,
  now,
  onOut,
  onVolunteer,
  onClose,
}: {
  session: Session;
  staffId: Id;
  shiftId?: Id;
  now: number;
  onOut: (absence: Absence) => void;
  onVolunteer: (day: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const { name } = personById(staffId);
  const left = shiftsLeft(session, staffId, now);
  const [length, setLength] = useState<Length>("shift");
  const [picked, setPicked] = useState(shiftId ?? left[0]?.id);
  const shift = left.find(({ id }) => id === picked);

  function confirm() {
    if (!shift && length !== "week") return;
    const range =
      length === "week"
        ? { start: now, end: weekRange.end }
        : length === "day"
          ? dayRange(dayOf(shift!.start))
          : { start: shift!.start, end: shift!.end };
    onOut({ staffId, range });
    onClose();
  }

  const choice =
    "flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-4 transition-colors hover:border-foreground has-checked:border-foreground has-checked:bg-muted";

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="out-title"
      className="m-auto max-h-[92dvh] w-[min(30rem,calc(100vw-1.5rem))] overflow-y-auto rounded-3xl bg-background p-5 text-foreground shadow-window backdrop:bg-black/40 backdrop:backdrop-blur-sm sm:p-8"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id="out-title" className="text-title">
          {name}
        </h2>
        <Button variant="secondary" size="icon" aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>

      {left.length > 0 ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            confirm();
          }}
        >
          <fieldset className="mt-3">
            <legend className="font-semibold">How long is {name} out?</legend>
            <div className="grid gap-2 pt-2">
              {lengths.map(({ value, label }) => (
                <label key={value} className={choice}>
                  <input
                    type="radio"
                    name="length"
                    checked={length === value}
                    onChange={() => setLength(value)}
                    className="size-5 accent-foreground"
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          {length !== "week" && (
            <fieldset className="mt-5">
              <legend className="font-semibold">{length === "shift" ? "Which shift?" : "Which day?"}</legend>
              <div className="grid gap-2 pt-2">
                {left.map((option) => (
                  <label key={option.id} className={choice}>
                    <input
                      type="radio"
                      name="shift"
                      checked={picked === option.id}
                      onChange={() => setPicked(option.id)}
                      className="size-5 accent-foreground"
                    />
                    <span>
                      <strong className="font-semibold">{days[dayOf(option.start)]}</strong>{" "}
                      {length === "shift" && `${jobOf(option).toLowerCase()}, ${hoursOf(option)}`}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <Button type="submit" size="lg" className="mt-6 w-full">
            {name}’s out
          </Button>
          <p className="pt-3 text-center text-sm text-muted-foreground">We never ask why.</p>
        </form>
      ) : (
        <p className="pt-3">{name} has no more shifts this week.</p>
      )}

      <fieldset className="mt-6 border-t pt-5">
        <legend className="sr-only">Up for extra shifts</legend>
        <p className="font-semibold">Up for extra shifts?</p>
        <p className="text-muted-foreground">Always optional. It only breaks a tie.</p>
        <div className="grid grid-cols-4 gap-2 pt-3 sm:grid-cols-7">
          {days.map((label, day) => (
            <label
              key={label}
              className="flex h-11 cursor-pointer items-center justify-center rounded-xl border border-dashed border-input font-semibold has-checked:border-solid has-checked:border-foreground has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
            >
              <input
                type="checkbox"
                className="sr-only"
                aria-label={label}
                checked={session.volunteerDays[staffId].includes(day)}
                onChange={() => onVolunteer(day)}
              />
              {label.slice(0, 3)}
            </label>
          ))}
        </div>
      </fieldset>
    </dialog>
  );
}
