"use client";

import { useEffect, useRef, useState } from "react";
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
    "flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border-2 border-apron/25 px-4 has-checked:border-apron has-checked:bg-counter hover:border-apron";

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="out-title"
      className="m-auto max-h-[92dvh] w-[min(30rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl bg-white p-5 text-apron backdrop:bg-apron/60 sm:p-7"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id="out-title" className="font-display text-3xl leading-tight">
          {name}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 cursor-pointer rounded-lg px-3 font-bold underline-offset-4 hover:underline"
        >
          Close
        </button>
      </div>

      {left.length > 0 ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            confirm();
          }}
        >
          <fieldset className="mt-3">
            <legend className="font-bold">How long is {name} out?</legend>
            <div className="grid gap-2 pt-2">
              {lengths.map(({ value, label }) => (
                <label key={value} className={choice}>
                  <input
                    type="radio"
                    name="length"
                    checked={length === value}
                    onChange={() => setLength(value)}
                    className="size-5 accent-apron"
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          {length !== "week" && (
            <fieldset className="mt-5">
              <legend className="font-bold">{length === "shift" ? "Which shift?" : "Which day?"}</legend>
              <div className="grid gap-2 pt-2">
                {left.map((option) => (
                  <label key={option.id} className={choice}>
                    <input
                      type="radio"
                      name="shift"
                      checked={picked === option.id}
                      onChange={() => setPicked(option.id)}
                      className="size-5 accent-apron"
                    />
                    <span>
                      <strong>{days[dayOf(option.start)]}</strong>{" "}
                      {length === "shift" && `${jobOf(option).toLowerCase()}, ${hoursOf(option)}`}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <button
            type="submit"
            className="mt-6 min-h-14 w-full cursor-pointer rounded-lg bg-board-red px-6 text-lg font-bold text-white transition-colors hover:bg-board-red-deep"
          >
            {name}’s out
          </button>
          <p className="pt-2 text-base text-apron-soft">We never ask why.</p>
        </form>
      ) : (
        <p className="pt-3">{name} has no more shifts this week.</p>
      )}

      <fieldset className="mt-6 border-t border-apron/20 pt-5">
        <legend className="sr-only">Up for extra shifts</legend>
        <p className="font-bold">Up for extra shifts?</p>
        <p className="text-base text-apron-soft">Always optional. It only breaks a tie.</p>
        <div className="grid grid-cols-4 gap-2 pt-3 sm:grid-cols-7">
          {days.map((label, day) => (
            <label
              key={label}
              className="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border-2 border-dashed border-apron-soft font-bold has-checked:border-solid has-checked:border-apron has-checked:bg-apron has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-3"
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
