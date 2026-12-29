import Image from "next/image";
import { HeroRota } from "@/components/home/HeroRota";
import baker from "@/images/home/baker.jpg";
import counter from "@/images/home/counter.jpg";
import kitchen from "@/images/home/kitchen.jpg";

const steps = [
  {
    title: "Say who’s out",
    text: "Tap their name and pick the shift, the day or the week. You’re never asked why.",
  },
  {
    title: "See the rota repair itself",
    text: "It looks for the fix that changes the fewest people’s days, including swaps where one person covers and another covers them.",
  },
  {
    title: "Ring the people on the list",
    text: "Soonest shift first, with the reason each person was picked. If someone says no, it works out another way.",
  },
  {
    title: "Change the rota",
    text: "Nothing moves until everyone involved has said yes.",
  },
];

const rules = [
  "Everyone has the skill the shift needs.",
  "Nobody is in two places at once.",
  "There are at least 11 hours between shifts.",
  "Nobody goes over their hours for the week.",
  "Nobody is booked when they’re away.",
  "A shift that has started stays put.",
];

export default function Home() {
  return (
    <>
      <main>
        <HeroRota>
          <header className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
            <p className="font-display text-2xl">Sam’s Out</p>
            <nav aria-label="On this page" className="flex gap-6 text-base font-semibold">
              <a className="py-2 underline-offset-4 hover:underline" href="#how">
                How it works
              </a>
              <a className="py-2 underline-offset-4 hover:underline" href="#rules">
                The rules
              </a>
            </nav>
          </header>
          <h1 className="pt-8 font-display text-[clamp(2.2rem,4.7vw,4.75rem)] leading-[1.02] tracking-[-0.01em] text-balance">
            <span className="block">Sam can’t come in.</span>{" "}
            <span className="block">The rota sorts itself out.</span>
          </h1>
          <p className="max-w-[34rem] pt-4 text-xl">
            For whoever runs the shift at a small cafe or shop. Find cover, see why it works, and
            know who to ring.
          </p>
        </HeroRota>

        <section id="how" className="bg-board-yellow">
          <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[5fr_6fr] lg:gap-16 lg:px-12 lg:py-24">
            <div>
              <h2 className="font-display text-4xl leading-tight text-balance lg:text-5xl">
                From “I can’t come in” to covered
              </h2>
              <Image
                src={counter}
                alt="Two cafe staff serving at a busy counter"
                sizes="(min-width: 64rem) 40vw, 100vw"
                className="mt-8 w-full rounded-lg"
              />
            </div>
            <ol className="flex flex-col justify-between gap-8">
              {steps.map(({ title, text }, index) => (
                <li key={title} className="grid grid-cols-[3rem_1fr]">
                  <span aria-hidden="true" className="font-display text-4xl leading-none">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="text-2xl font-bold leading-tight">{title}</h3>
                    <p className="max-w-prose pt-1">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="rules" className="grid bg-apron text-white lg:grid-cols-2">
          <Image
            src={kitchen}
            alt="A cook in a striped apron chopping onions in a cafe kitchen"
            sizes="(min-width: 64rem) 50vw, 100vw"
            className="h-72 w-full object-cover object-[60%_30%] sm:h-96 lg:h-full"
          />
          <div className="px-5 py-14 sm:px-8 lg:px-16 lg:py-24">
            <h2 className="font-display text-4xl leading-tight text-balance lg:text-5xl">
              Six rules it never breaks
            </h2>
            <ul className="pt-8 text-xl">
              {rules.map((rule) => (
                <li key={rule} className="border-t border-white/25 py-3">
                  {rule}
                </li>
              ))}
            </ul>
            <p className="max-w-prose pt-5 text-base text-white/80">
              If a shift can’t be covered without breaking one, it stays open and you’re told what’s
              in the way. These are the app’s own rules, not legal advice.
            </p>
          </div>
        </section>

        <section className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[6fr_4fr] lg:gap-20 lg:px-12 lg:py-24">
          <div>
            <h2 className="font-display text-4xl leading-tight text-balance lg:text-5xl">
              It’s fine to say no
            </h2>
            <div className="max-w-prose space-y-4 pt-5 text-xl">
              <p>
                Staff can say when they’d like extra shifts. Between two equally good choices, the
                app picks the person who offered. It’s always optional.
              </p>
              <p>
                Saying no only counts for today. It never makes someone more or less likely to be
                picked next time.
              </p>
            </div>
          </div>
          <Image
            src={baker}
            alt="A smiling baker in a flat cap slicing a loaf"
            sizes="(min-width: 64rem) 35vw, 100vw"
            className="aspect-[4/5] w-full max-w-md rounded-lg object-cover object-top"
          />
        </section>
      </main>

      <footer className="bg-steel px-5 py-8 text-base text-apron-soft sm:px-8 lg:px-12">
        <p className="max-w-prose">
          The cafe, its staff and their phone numbers are made up. The people pictured come from
          public domain (CC0) photos and have no connection with Sam’s Out.
        </p>
      </footer>
    </>
  );
}
