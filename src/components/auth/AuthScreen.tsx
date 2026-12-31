import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  CallCard,
  OnePlace,
  Rest,
  RightSkill,
  SaidYes,
  SayWho,
  TimeAway,
  WeekHours,
  Window,
} from "@/components/home/pictures";
import { Mark } from "@/components/Mark";
import counter from "@/images/home/counter.jpg";
import jo from "@/images/home/jo-hero.jpg";
import kitchen from "@/images/home/kitchen.jpg";
import sam from "@/images/home/sam-hero.jpg";

const focusOnArrival = (heading: HTMLHeadingElement | null) => heading?.focus();

/** Who the yellow shift on the wall belongs to. On the sign-up page it's the name being typed. */
type Shift = { who: string; job: string };

/** The shared frame for every login screen: the form, beside a wall of shifts and people. */
export function AuthScreen({
  title,
  intro,
  shift,
  arrived = false,
  children,
}: {
  title: string;
  intro: ReactNode;
  shift: Shift;
  /** True when this replaces a form, so screen readers move to the new heading. */
  arrived?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="on-ink grid">
        <main className="wrap grid content-center py-14 [--wrap:26.5rem]">
          <Link href="/" className="mx-auto rounded-xl" aria-label="Covered, home page">
            <Mark className="size-12" />
          </Link>
          <h1
            key={title}
            ref={arrived ? focusOnArrival : undefined}
            tabIndex={arrived ? -1 : undefined}
            className="pt-8 text-center text-title text-balance outline-none"
          >
            {title}
          </h1>
          <p className="pt-3 text-center text-balance text-muted-foreground">{intro}</p>
          {children}
        </main>
      </div>
      <Wall shift={shift} />
    </div>
  );
}

const Photo = ({ src, position = "" }: { src: StaticImageData; position?: string }) => (
  <Image
    src={src}
    alt=""
    sizes="20rem"
    className={`h-72 w-full rounded-3xl object-cover ${position}`}
  />
);

/**
 * Three tilted columns that run off every edge, and slide into place as the page opens. It's only a
 * picture, so screen readers skip it.
 */
function Wall({ shift: { who, job } }: { shift: Shift }) {
  return (
    <div aria-hidden="true" className="relative overflow-hidden bg-primary/90 max-lg:hidden">
      <div className="absolute top-1/2 left-1/2 grid w-[62rem] -translate-1/2 -rotate-12 grid-cols-3 items-center gap-5 *:grid *:gap-5">
        <div className="play-slide still [--y:9rem]">
          <Photo src={kitchen} position="object-[60%_30%]" />
          <TimeAway />
          <SayWho />
          <Photo src={counter} />
        </div>
        <div className="play-slide still [--y:-9rem]">
          <CallCard />
          <Photo src={jo} position="object-[50%_15%]" />
          <Window className="p-3">
            <div className="rounded-xl bg-shift-yellow p-5">
              <p className="truncate text-heading">{who}</p>
              <p className="font-medium">{job}</p>
            </div>
          </Window>
          <WeekHours />
          <OnePlace />
          <SaidYes />
        </div>
        <div className="play-slide still [--y:9rem]">
          <RightSkill />
          <Rest />
          <Photo src={sam} position="object-[30%_20%]" />
          <SaidYes />
          <WeekHours />
          <Photo src={kitchen} />
        </div>
      </div>
    </div>
  );
}
