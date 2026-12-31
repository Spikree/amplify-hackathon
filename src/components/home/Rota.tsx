import Image from "next/image";
import type { CSSProperties } from "react";
import {
  clock,
  coverFor,
  dayEnd,
  dayStart,
  nameOf,
  people,
  shifts,
  workerFor,
  type Person,
  type PersonId,
  type Shift,
  type Stage,
} from "./friday";

const hours = [8, 10, 12, 14, 16, 18];

const jobColour: Record<Shift["job"], string> = {
  "Opens up": "bg-shift-yellow",
  Till: "bg-shift-blue text-white",
  Kitchen: "bg-shift-green text-white",
};

/** How far through the day an hour falls, from 0 to 1. */
const across = (hour: number) => (hour - dayStart) / (dayEnd - dayStart);

function slot(person: PersonId, { start, end }: { start: number; end: number }) {
  return {
    "--person": people.findIndex(({ id }) => id === person),
    "--from": across(start),
    "--length": across(end) - across(start),
  } as CSSProperties;
}

function describeDay({ id, offer }: Person, stage: Stage) {
  if (id === "sam" && stage !== "normal") return "Out today";
  const working = shifts.filter((shift) => workerFor(shift, stage) === id);
  if (working.length > 0) {
    return working
      .map(({ job, start, end }) => `${job}, ${clock(start)} to ${clock(end)}`)
      .join(". ");
  }
  return offer
    ? `Not working. Happy to do extra, ${clock(offer.start)} to ${clock(offer.end)}`
    : "Not working";
}

export function Rota({ stage }: { stage: Stage }) {
  return (
    <div className="rota">
      <div aria-hidden="true" className="relative ml-(--names) h-7 text-sm text-muted-foreground">
        {hours.map((hour, index) => (
          <span
            key={hour}
            style={{ left: `${across(hour) * 100}%` }}
            className={`absolute -translate-x-1/2 last:-translate-x-full ${index % 2 ? "hidden sm:block" : ""}`}
          >
            {clock(hour)}
          </span>
        ))}
      </div>

      <div className="relative">
        <ul>
          {people.map((person) => (
            <li
              key={person.id}
              className="flex h-(--row) items-center gap-2.5 border-t sm:gap-3"
            >
              <Image
                src={person.face}
                alt=""
                sizes="40px"
                className={`hidden size-9 rounded-full object-cover ring-1 ring-foreground/10 min-[22.5rem]:block sm:size-10 ${
                  person.id === "sam" && stage !== "normal" ? "opacity-40 grayscale" : ""
                }`}
              />
              <div className="leading-tight">
                <p className="font-semibold">{person.name}</p>
                <p className="text-sm leading-tight text-muted-foreground">{person.skills}</p>
                <p className="sr-only">{describeDay(person, stage)}</p>
              </div>
            </li>
          ))}
        </ul>

        <div aria-hidden="true" className="rota-layer">
          {hours.map((hour, index) => (
            <span
              key={hour}
              style={{ left: `${across(hour) * 100}%` }}
              className={`absolute inset-y-0 w-px bg-border ${index % 2 ? "hidden sm:block" : ""}`}
            />
          ))}

          {stage !== "normal" && (
            <div
              className="rota-slot hatch flex items-center justify-center rounded-xl"
              style={slot("sam", { start: 7, end: 13 })}
            >
              <span className="rounded-full bg-background px-3 py-1 text-sm font-semibold whitespace-nowrap">
                Out today
              </span>
            </div>
          )}

          {people.map(
            ({ id, offer }) =>
              offer && (
                <div
                  key={id}
                  className="rota-slot flex items-center rounded-xl border border-dashed border-input bg-background px-2 text-sm leading-tight font-medium text-muted-foreground sm:px-3"
                  style={slot(id, offer)}
                >
                  Happy to do extra
                </div>
              ),
          )}

          {shifts.map((shift) => (
            <ShiftBar key={shift.id} shift={shift} stage={stage} />
          ))}
        </div>
      </div>
    </div>
  );
}

function ShiftBar({ shift, stage }: { shift: Shift; stage: Stage }) {
  const moved = coverFor(shift, stage) !== undefined;
  const needsCover = shift.usual === "sam" && stage !== "normal" && !moved;

  return (
    <div
      className={`rota-slot rota-shift flex flex-col justify-center overflow-hidden rounded-xl px-2 text-sm leading-tight sm:px-3 ${
        needsCover ? "bg-shift-red text-white" : jobColour[shift.job]
      } ${moved ? "ring-2 ring-foreground ring-inset" : ""} ${shift.cover ? "z-10" : ""}`}
      style={slot(workerFor(shift, stage), shift)}
    >
      <span className="truncate font-semibold">
        {needsCover ? "Needs cover" : shift.job}
        {moved && <span className="hidden sm:inline">, was {nameOf(shift.usual)}’s</span>}
      </span>
      <span className="truncate">
        {clock(shift.start)}–{clock(shift.end)}
      </span>
    </div>
  );
}
