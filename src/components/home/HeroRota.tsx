"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import joPhoto from "@/images/home/jo-hero.jpg";
import samPhoto from "@/images/home/sam-hero.jpg";
import {
  calls,
  clock,
  dayEnd,
  dayStart,
  nameOf,
  people,
  shifts,
  workerFor,
  type PersonId,
  type Shift,
  type Stage,
} from "./friday";

const REPAIR_DELAY_MS = 1300;
const PHOTO_SIZES = "(min-width: 64rem) 38vw, 100vw";

const jobColour: Record<Shift["job"], string> = {
  "Opens up": "bg-board-yellow text-apron",
  Till: "bg-board-blue text-white",
  Kitchen: "bg-board-green text-white",
};

function slot(person: PersonId, start: number, end: number) {
  const day = dayEnd - dayStart;
  return {
    "--person": people.findIndex(({ id }) => id === person),
    "--from": (start - dayStart) / day,
    "--length": (end - start) / day,
  } as CSSProperties;
}

function describeDay(person: PersonId, stage: Stage) {
  if (person === "sam" && stage !== "normal") return "Out today";
  const working = shifts.filter((shift) => workerFor(shift, stage) === person);
  if (working.length === 0) return "Not working. Happy to do extra, 12:00 to 18:00";
  return working
    .map(({ job, start, end }) => `${job}, ${clock(start)} to ${clock(end)}`)
    .join(". ");
}

export function HeroRota({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<Stage>("normal");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function toggleSam() {
    clearTimeout(timer.current);
    if (stage !== "normal") {
      setStage("normal");
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setStage("covered");
      return;
    }
    setStage("out");
    timer.current = setTimeout(() => setStage("covered"), REPAIR_DELAY_MS);
  }

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_38%]">
      <div className="flex flex-col px-5 pt-5 sm:px-8 lg:col-start-1 lg:row-start-1 lg:px-12">
        {children}
      </div>

      <HeroPhoto stage={stage} />

      <section
        aria-labelledby="friday"
        className="px-3 pb-12 pt-3 sm:px-8 lg:col-start-1 lg:row-start-2 lg:px-12 lg:pt-6"
      >
        <div className="rounded-lg bg-steel p-3 sm:p-5 lg:py-4">
          <div className="flex items-center justify-between gap-4 pb-3">
            <h2 id="friday" className="text-xl font-bold">
              Friday
            </h2>
            <button
              type="button"
              onClick={toggleSam}
              className={`min-h-12 cursor-pointer rounded-md px-6 text-lg font-bold ${
                stage === "normal"
                  ? "bg-board-red text-white hover:bg-[#a5211a]"
                  : "bg-apron text-white hover:bg-[#2c4060]"
              }`}
            >
              {stage === "normal" ? "Sam’s out" : "Put Sam back"}
            </button>
          </div>

          <Rota stage={stage} />
          <Result stage={stage} />
        </div>
      </section>
    </div>
  );
}

function HeroPhoto({ stage }: { stage: Stage }) {
  return (
    <div className="apron-stripe relative mt-6 h-64 overflow-hidden [--stripe:22px] sm:h-96 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:h-auto">
      <Image
        src={samPhoto}
        alt="Sam steaming milk at the coffee machine"
        fill
        preload
        fetchPriority="high"
        sizes={PHOTO_SIZES}
        data-shown={stage === "normal"}
        className={`hero-photo object-cover object-[50%_18%] lg:object-[30%_50%] ${
          stage === "normal" ? "" : "translate-x-full"
        }`}
      />
      <Image
        src={joPhoto}
        alt="Jo, smiling, with a phone in hand"
        fill
        loading="eager"
        sizes={PHOTO_SIZES}
        data-shown={stage === "covered"}
        className={`hero-photo object-cover object-[50%_8%] lg:object-center ${
          stage === "covered" ? "" : "-translate-x-full"
        }`}
      />
      <p className="absolute bottom-0 left-0 bg-apron px-5 py-3 text-lg font-bold text-white lg:bottom-auto lg:left-auto lg:right-0 lg:top-0">
        {stage === "normal" && "Sam opens up at 07:00"}
        {stage === "out" && "Nobody opens up at 07:00"}
        {stage === "covered" && "Jo opens up at 07:00"}
      </p>
    </div>
  );
}

function Rota({ stage }: { stage: Stage }) {
  return (
    <div>
      <div className="rota">
        <ul>
          {people.map(({ id, name, face }) => (
            <li
              key={id}
              className="rota-row flex items-center gap-2 border-t border-apron/20 sm:gap-3"
            >
              <Image
                src={face}
                alt=""
                sizes="44px"
                className={`size-9 rounded-full object-cover sm:size-11 ${
                  id === "sam" && stage !== "normal" ? "opacity-40 grayscale" : ""
                }`}
              />
              <span className="text-base font-bold sm:text-lg">{name}</span>
              <span className="sr-only">{describeDay(id, stage)}</span>
            </li>
          ))}
        </ul>

        <div className="rota-layer" aria-hidden="true">
          {stage !== "normal" && (
            <div
              className="rota-slot apron-stripe flex items-center justify-center rounded-md [--stripe:8px]"
              style={slot("sam", 7, 13)}
            >
              <span className="whitespace-nowrap bg-apron px-2 py-1 text-sm font-bold text-white sm:px-3 sm:text-base">
                Out today
              </span>
            </div>
          )}

          <div
            className="rota-slot flex items-center rounded-md border-2 border-dashed border-apron-soft px-2 text-sm font-semibold leading-tight text-apron-soft sm:px-3 sm:text-base"
            style={slot("charlie", 12, 18)}
          >
            Happy to do extra
          </div>

          {shifts.map((shift) => (
            <ShiftBar key={shift.id} shift={shift} stage={stage} />
          ))}
        </div>
      </div>

      <div className="flex justify-between border-t border-apron/20 pl-[6.25rem] pt-1 text-sm text-apron-soft sm:pl-36">
        <span>{clock(dayStart)}</span>
        <span>{clock(dayEnd)}</span>
      </div>
    </div>
  );
}

function ShiftBar({ shift, stage }: { shift: Shift; stage: Stage }) {
  const uncovered = stage === "out" && shift.usual === "sam";
  const moved = stage === "covered" && shift.cover;
  const style = {
    ...slot(workerFor(shift, stage), shift.start, shift.end),
    // Jo's own shift leaves first, which frees Jo to take Sam's.
    "--wait": moved && shift.usual === "sam" ? "550ms" : "0ms",
  } as CSSProperties;

  return (
    <div
      className={`rota-slot rota-shift flex flex-col justify-center overflow-hidden rounded-md px-1.5 text-sm leading-tight sm:px-3 sm:text-base lg:text-[0.9375rem] lg:leading-[1.15] ${
        uncovered ? "bg-board-red text-white" : jobColour[shift.job]
      } ${moved ? "ring-[3px] ring-inset ring-apron" : ""}`}
      style={style}
    >
      <span className="truncate font-bold">
        {uncovered ? "Needs cover" : shift.job}
        {moved && <span className="hidden sm:inline">, was {nameOf(shift.usual)}’s</span>}
      </span>
      <span className="truncate">
        {clock(shift.start)}–{clock(shift.end)}
      </span>
    </div>
  );
}

function Result({ stage }: { stage: Stage }) {
  return (
    <div role="status" className="pt-3 lg:min-h-44">
      {stage === "normal" && (
        <p className="max-w-prose">
          It’s 6am and the phone rings. Sam can’t come in, and only Sam and Jo have keys. Press{" "}
          <strong>Sam’s out</strong> to see what the rota does.
        </p>
      )}
      {stage === "out" && (
        <p className="max-w-prose">
          <strong>Sam’s shift needs cover.</strong> Nobody free has keys.
        </p>
      )}
      {stage === "covered" && (
        <>
          <p>
            <strong>Covered if both say yes.</strong> Two people to call:
          </p>
          <ol className="grid gap-x-8 gap-y-4 pt-3 sm:grid-cols-2">
            {calls.map(({ name, phone, ask, why }) => (
              <li key={name} className="border-l-4 border-board-yellow pl-3">
                <p className="font-bold">
                  {name}, <span className="whitespace-nowrap">{phone}</span>
                </p>
                <p>{ask}</p>
                <p className="text-base text-apron-soft">{why}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
