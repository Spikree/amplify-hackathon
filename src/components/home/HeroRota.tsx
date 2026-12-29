"use client";

import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import joPhoto from "@/images/home/jo-hero.jpg";
import samPhoto from "@/images/home/sam-hero.jpg";
import { helpers, photoCaption, story, type Stage } from "./friday";
import { Rota } from "./Rota";

/** Long enough to read each line of the story before the next shift moves. */
const STEP_MS = 1400;
const nextStage: Partial<Record<Stage, Stage>> = { out: "freed", freed: "covered" };

const PHOTO_SIZES = "(min-width: 64rem) 46vw, 100vw";

export function HeroRota({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<Stage>("normal");

  useEffect(() => {
    const next = nextStage[stage];
    if (!next) return;
    const timer = setTimeout(() => setStage(next), STEP_MS);
    return () => clearTimeout(timer);
  }, [stage]);

  function toggleSam() {
    if (stage !== "normal") {
      setStage("normal");
      return;
    }
    const skipToEnd = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setStage(skipToEnd ? "covered" : "out");
  }

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_38%]">
      <div className="px-(--edge) pt-5 lg:pr-12 lg:pt-7">{children}</div>

      <HeroPhoto stage={stage} />

      <section
        id="friday"
        aria-labelledby="friday-title"
        className="scroll-mt-4 px-(--edge) pb-14 pt-5 lg:pr-12 lg:pt-8"
      >
        <div className="overflow-hidden rounded-xl border border-apron/15 bg-white shadow-board">
          <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 px-3 pb-3 pt-4 sm:px-5 lg:pt-5">
            <h2 id="friday-title" className="text-xl font-bold leading-tight sm:self-end">
              Friday, 6am
            </h2>
            <button
              type="button"
              onClick={toggleSam}
              className={`min-h-12 cursor-pointer rounded-lg px-6 text-lg font-bold text-white transition-colors active:translate-y-px sm:row-span-2 ${
                stage === "normal"
                  ? "bg-board-red hover:bg-board-red-deep"
                  : "bg-apron hover:bg-apron-lift"
              }`}
            >
              {stage === "normal" ? "Sam’s out" : "Put Sam back"}
            </button>
            <p
              role="status"
              className="col-span-2 min-h-[calc(2lh+0.5rem)] pt-2 leading-snug min-[22.5rem]:min-h-0 sm:col-span-1 sm:self-start sm:pt-0.5"
            >
              {story[stage]}
            </p>
          </div>

          <div className="px-3 pb-2 sm:px-5">
            <Rota stage={stage} />
          </div>

          {/* Both lists share one grid cell, so swapping them never shifts the page. */}
          <div className="grid border-t border-apron/15 bg-steel px-3 pb-5 pt-4 sm:px-5">
            <Helpers title="Why it isn’t one easy call" shown={stage !== "covered"} />
            <Helpers title="Who to call" shown={stage === "covered"} calling />
          </div>
        </div>
      </section>
    </div>
  );
}

function HeroPhoto({ stage }: { stage: Stage }) {
  return (
    <div className="apron-stripe relative mt-7 h-64 overflow-hidden [--stripe:22px] sm:h-96 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:h-auto">
      {/* One pixel larger than the frame, so no stripe shows along the photo's edge. */}
      <div className="absolute -inset-px">
        <Image
          src={samPhoto}
          alt="Sam steaming milk at the coffee machine"
          fill
          preload
          fetchPriority="high"
          placeholder="blur"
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
          placeholder="blur"
          sizes={PHOTO_SIZES}
          data-shown={stage === "covered"}
          className={`hero-photo object-cover object-[50%_8%] lg:object-center ${
            stage === "covered" ? "" : "-translate-x-full"
          }`}
        />
      </div>
      <p className="absolute bottom-0 left-0 bg-apron py-3 pl-(--edge) pr-5 font-bold text-white lg:bottom-auto lg:left-auto lg:right-0 lg:top-0 lg:px-5">
        {photoCaption[stage]}
      </p>
    </div>
  );
}

function Helpers({
  title,
  shown,
  calling = false,
}: {
  title: string;
  shown: boolean;
  calling?: boolean;
}) {
  return (
    <div className={`[grid-area:1/1] ${shown ? "" : "invisible"}`}>
      <h3 className="font-bold">{title}</h3>
      <ul className="grid gap-x-8 gap-y-4 pt-3 leading-snug sm:grid-cols-2">
        {helpers.map(({ name, phone, problem, ask }) => {
          const [first, second] = calling ? ask : problem;
          return (
            <li
              key={name}
              className={`border-l-4 pl-3 ${calling ? "border-board-yellow" : "border-apron/20"}`}
            >
              <p>
                <strong>{name}</strong>
                {calling && <span className="whitespace-nowrap pl-2">{phone}</span>}
              </p>
              <p>{first}</p>
              <p className="text-base leading-snug text-apron-soft">{second}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
