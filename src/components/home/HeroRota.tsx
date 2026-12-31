"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import joPhoto from "@/images/home/jo-hero.jpg";
import samPhoto from "@/images/home/sam-hero.jpg";
import { helpers, photoCaption, story, type Stage } from "./friday";
import { Rota } from "./Rota";

/** Long enough to read each line of the story before the next shift moves. */
const STEP_MS = 1400;
const nextStage: Partial<Record<Stage, Stage>> = { out: "freed", freed: "covered" };
const wantsLessMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One Friday at a cafe. Take Sam off the rota, and it repairs itself. */
export function HeroRota() {
  const [stage, setStage] = useState<Stage>("normal");
  const panel = useRef<HTMLElement>(null);
  /** True once someone has reached for the button, so it never changes under their finger. */
  const inHand = useRef(false);

  // Plays once by itself on the way past, so nobody has to find the button to see what it does.
  useEffect(() => {
    if (wantsLessMotion()) return;
    let timer: ReturnType<typeof setTimeout>;
    const watcher = new IntersectionObserver(
      ([{ isIntersecting }]) => {
        if (!isIntersecting) return;
        watcher.disconnect();
        timer = setTimeout(
          () => setStage((now) => (now === "normal" && !inHand.current ? "out" : now)),
          700,
        );
      },
      { rootMargin: "0px 0px -60% 0px" },
    );
    watcher.observe(panel.current!);
    return () => {
      watcher.disconnect();
      clearTimeout(timer);
    };
  }, []);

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
    setStage(wantsLessMotion() ? "covered" : "out");
  }

  const takeHold = () => {
    inHand.current = true;
  };

  return (
    <section
      ref={panel}
      aria-labelledby="friday-title"
      className="wrap rounded-3xl bg-muted p-2 [--wrap:70.5rem] max-sm:w-[calc(100%-1rem)] sm:rounded-4xl sm:p-6 lg:p-10"
    >
      <div className="grid overflow-hidden rounded-2xl bg-background shadow-window sm:rounded-3xl lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="p-4 sm:p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 id="friday-title" className="text-heading">
              Friday, 6am
            </h2>
            <Button
              variant={stage === "normal" ? "default" : "secondary"}
              onPointerEnter={takeHold}
              onFocus={takeHold}
              onClick={toggleSam}
            >
              {stage === "normal" ? "Sam’s out" : "Put Sam back"}
            </Button>
          </div>
          <p role="status" className="min-h-[2lh] pt-1 text-muted-foreground sm:min-h-0">
            {story[stage]}
          </p>
          <div className="pt-4">
            <Rota stage={stage} />
          </div>
          {/* Both lists share one grid cell, so swapping them never shifts the page. */}
          <div className="grid pt-6">
            <Helpers title="Why it isn’t one easy call" shown={stage !== "covered"} />
            <Helpers title="Who to call" shown={stage === "covered"} calling />
          </div>
        </div>
        <Photo stage={stage} />
      </div>
    </section>
  );
}

/** Whoever opens up. Hidden on small screens, where the rota needs the room. */
function Photo({ stage }: { stage: Stage }) {
  return (
    <div className="hatch relative m-3 ml-0 overflow-hidden rounded-2xl max-lg:hidden">
      <Image
        src={samPhoto}
        alt="Sam steaming milk at the coffee machine"
        fill
        placeholder="blur"
        sizes="18rem"
        data-shown={stage === "normal"}
        className={`rota-photo object-cover object-[25%_50%] ${stage === "normal" ? "" : "translate-x-full"}`}
      />
      <Image
        src={joPhoto}
        alt="Jo, smiling, with a phone in hand"
        fill
        placeholder="blur"
        sizes="18rem"
        data-shown={stage === "covered"}
        className={`rota-photo object-cover ${stage === "covered" ? "" : "-translate-x-full"}`}
      />
      <p className="absolute inset-x-3 bottom-3 rounded-xl bg-background px-4 py-3 font-semibold">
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
      <h3 className="font-semibold">{title}</h3>
      <ul className="grid gap-2 pt-3 leading-snug sm:grid-cols-2">
        {helpers.map(({ name, phone, problem, ask }) => {
          const [first, second] = calling ? ask : problem;
          return (
            <li key={name} className="rounded-2xl bg-muted p-4">
              <p className="flex justify-between gap-3">
                <strong className="font-semibold">{name}</strong>
                {calling && <span className="whitespace-nowrap">{phone}</span>}
              </p>
              <p className="pt-1">{first}</p>
              <p className="text-muted-foreground">{second}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
