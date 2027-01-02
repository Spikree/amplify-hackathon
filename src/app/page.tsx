import { ArrowRight } from "lucide-react";
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { HeroRota } from "@/components/home/HeroRota";
import { Logos } from "@/components/home/Logos";
import {
  at,
  CallCard,
  OnePlace,
  Repair,
  Rest,
  RightSkill,
  SaidYes,
  SayWho,
  Started,
  TimeAway,
  WeakSpots,
  WeekHours,
} from "@/components/home/pictures";
import { Play } from "@/components/home/Play";
import { Statement } from "@/components/home/Statement";
import { Workplaces } from "@/components/home/Workplaces";
import { Mark } from "@/components/Mark";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { Button } from "@/components/ui/button";
import joFace from "@/images/home/face-jo.jpg";
import samFace from "@/images/home/face-sam.jpg";
import joPhoto from "@/images/home/jo-hero.jpg";

const steps = [
  {
    title: "Say who’s out",
    text: "Tap their name, then pick the shift, the day or the week.",
    picture: <SayWho />,
  },
  {
    title: "See the rota repair itself",
    text: "It looks for the fix that changes the fewest people’s days, including swaps where one person covers and another covers them.",
    picture: <Repair />,
    wide: true,
  },
  {
    title: "Ring the people on the list",
    text: "Soonest shift first, with the reason each person was picked. If someone says no, it works out another way.",
    picture: <CallCard />,
    photo: joPhoto,
    wide: true,
  },
  {
    title: "Change the rota",
    text: "Nothing moves until everyone involved has said yes.",
    picture: <SaidYes />,
  },
];

const rules = [
  { title: "Everyone has the skill the shift needs.", picture: <RightSkill /> },
  { title: "Nobody is in two places at once.", picture: <OnePlace /> },
  { title: "There are at least 11 hours between shifts.", picture: <Rest /> },
  { title: "Nobody goes over their hours for the week.", picture: <WeekHours /> },
  { title: "Nobody is booked when they’re away.", picture: <TimeAway /> },
  { title: "A shift that has started stays put.", picture: <Started /> },
];

const promises = [
  {
    title: "Being asked is optional",
    text: "Staff say if it’s OK to ask them about cover. Anyone who hasn’t is only suggested when nobody else could do it.",
  },
  {
    title: "A no only counts once",
    text: "Whoever says no is left out of this repair. It never makes them more or less likely to be picked next time.",
  },
  {
    title: "Nobody’s asked why",
    text: "The rota only needs to know that someone is out. It never asks for the reason, or keeps one.",
  },
];

export default function Home() {
  return (
    <div className="bg-primary">
      <div className="rounded-b-4xl bg-background">
        <SiteHeader />
        <main>
          <Hero />
          <HeroRota />
          <Logos />
          <HowItWorks />
          <Rules />
          <Gaps />
          <Workplaces />
          <SayingNo />
          <TryIt />
        </main>
      </div>
      <SiteFooter />
    </div>
  );
}

/** The headline plays its story once: Sam's photo turns grey, Jo pops up, and the logo's gap is covered. */
const Hero = () => (
  <section className="wrap pt-20 pb-20 text-center sm:pt-24 lg:pb-20">
    <h1 className="text-display max-sm:leading-[1.2]">
      <span className="block">
        Sam <Face photo={samFace} className="play-grey grayscale" style={at(0.6)} /> can’t come in.
      </span>{" "}
      <span className="play-darken block" style={at(1.1)}>
        Jo <Face photo={joFace} className="play-pop" style={at(1.1)} /> can.
      </span>{" "}
      <span className="play-darken block" style={at(1.8)}>
        <Mark className="play-cover mr-[0.08em] inline-block size-[0.84em] align-[-0.1em]" />{" "}
        Covered.
      </span>
    </h1>
    <p className="mx-auto max-w-[33rem] pt-7 text-xl leading-snug max-sm:pt-9 text-balance text-muted-foreground">
      Say who’s out. Covered repairs the rota, shows why it works, and lists who to call.
    </p>
    <Actions />
  </section>
);

/** Someone's face, the height of the words around it. */
const Face = ({
  photo,
  className,
  style,
}: {
  photo: StaticImageData;
  className: string;
  style: CSSProperties;
}) => (
  <Image
    src={photo}
    alt=""
    loading="eager"
    sizes="5rem"
    className={`mx-[0.04em] inline-block size-[0.84em] rounded-[24%] object-cover align-[-0.1em] ring-1 ring-foreground/10 ${className}`}
    style={style}
  />
);

const Actions = () => (
  <p className="flex flex-wrap justify-center gap-2 pt-9 max-sm:gap-3 max-sm:pt-11">
    <Button asChild size="lg">
      <Link href="/demo">Try the demo</Link>
    </Button>
    <Button asChild size="lg" variant="secondary">
      <Link href="/signup">
        Sign up <ArrowRight />
      </Link>
    </Button>
  </p>
);

const HowItWorks = () => (
  <section id="how" className="wrap border-t py-28 lg:py-36">
    <Statement
      title="Finding cover used to take all morning. Now it’s a short list."
      text="Every manager knows the 6am message. An hour of ringing round later, the only person free doesn’t have the keys."
    />
    <ol className="grid gap-7 pt-18 lg:grid-cols-5 lg:gap-5 lg:pt-20">
      {steps.map(({ title, text, picture, photo, wide }, index) => (
        <li
          key={title}
          className={`relative flex flex-col justify-between gap-10 overflow-hidden rounded-3xl bg-muted p-6 sm:p-8 lg:min-h-104 ${
            wide ? "lg:col-span-3" : "lg:col-span-2"
          } ${photo ? "lg:pr-[46%]" : ""}`}
        >
          <div className="max-w-[26rem]">
            <h3 className="text-heading text-balance">
              {index + 1}. {title}
            </h3>
            <p className="pt-2 text-pretty text-muted-foreground">{text}</p>
          </div>
          <Play again aria-hidden="true">
            {picture}
          </Play>
          {photo && (
            <Image
              src={photo}
              alt=""
              sizes="18rem"
              className="absolute inset-y-0 right-0 h-full w-2/5 object-cover object-[50%_15%] max-lg:hidden"
            />
          )}
        </li>
      ))}
    </ol>
  </section>
);

const Rules = () => (
  <section id="rules" className="wrap py-28 lg:py-36">
    <h2 className="text-center text-title text-balance">Six rules it never breaks.</h2>
    <ul className="grid gap-7 pt-16 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
      {rules.map(({ title, picture }) => (
        <Card key={title} title={title}>
          {picture}
        </Card>
      ))}
    </ul>
    <p className="mx-auto max-w-[40rem] pt-10 text-center text-balance text-muted-foreground max-sm:pt-14">
      If a shift can’t be covered without breaking one, it stays open and you’re told what’s in the
      way. These are the app’s own rules, not legal advice.
    </p>
  </section>
);

const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <li className="flex min-h-76 flex-col rounded-3xl bg-muted p-4 min-[360px]:p-6 sm:min-h-80">
    <h3 className="px-2 pt-1 text-center text-xl leading-snug font-semibold tracking-[-0.02em] text-balance">
      {title}
    </h3>
    <Play again aria-hidden="true" className="my-auto pt-6">
      {children}
    </Play>
  </li>
);

const Gaps = () => (
  <section className="wrap grid items-center gap-16 pt-8 pb-32 lg:grid-cols-2 lg:pt-4 lg:pb-40">
    <div>
      <h2 className="text-title text-balance">Know which shifts have no backup.</h2>
      <p className="max-w-[28rem] pt-5 text-lg text-pretty text-muted-foreground">
        Covered tries the week with each person out, one day at a time. On the demo’s rota, 47 tests
        find 15 weak spots.
      </p>
      <Button asChild variant="secondary" className="mt-8">
        <Link href="/demo/rota">Test the demo’s rota</Link>
      </Button>
    </div>
    <Play
      again
      aria-hidden="true"
      className="grid place-items-center rounded-3xl bg-muted p-5 sm:p-10 lg:aspect-square"
    >
      <WeakSpots />
    </Play>
  </section>
);

const SayingNo = () => (
  <section className="wrap py-28 lg:py-36">
    <Statement
      title="It’s fine to say no."
      text="The rota is there to help people, not to keep score of them."
    />
    <ul className="grid gap-14 pt-18 lg:grid-cols-3 lg:gap-12 lg:pt-20">
      {promises.map(({ title, text }) => (
        <li key={title} className="border-t pt-6 max-sm:pt-8">
          <h3 className="text-xl font-semibold tracking-[-0.02em]">{title}</h3>
          <p className="max-w-[34rem] pt-2 text-pretty text-muted-foreground">{text}</p>
        </li>
      ))}
    </ul>
  </section>
);

const TryIt = () => (
  <section className="wrap pt-12 pb-36 text-center lg:pb-44">
    <h2 className="text-[clamp(2.25rem,8vw,3.75rem)] leading-[1.02] font-semibold tracking-[-0.035em]">
      <span className="block">Break this rota.</span> It fixes itself.
    </h2>
    <p className="mx-auto max-w-[27rem] pt-6 text-lg text-balance text-muted-foreground">
      It’s a made-up cafe. No login needed, and what you change stays in your browser.
    </p>
    <Actions />
  </section>
);
