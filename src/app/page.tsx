import Image from "next/image";
import Link from "next/link";
import { HeroRota } from "@/components/home/HeroRota";
import { Mark } from "@/components/Mark";
import counter from "@/images/home/counter.jpg";
import kitchen from "@/images/home/kitchen.jpg";
import team from "@/images/home/team.jpg";

const links = [
  { href: "#how", label: "How it works" },
  { href: "#rules", label: "The rules" },
];

/** Skills are whatever a team calls them, so each kind of workplace has its own. */
const workplaces = [
  { name: "Cafes", skills: ["Keys", "Till", "Kitchen"] },
  { name: "Shops", skills: ["Keys", "Till", "Stockroom"] },
  { name: "Salons", skills: ["Cutting", "Colour", "Front desk"] },
  { name: "Warehouses", skills: ["Forklift", "Packing", "Loading"] },
  { name: "Care homes", skills: ["Medication", "First aid", "Kitchen"] },
  { name: "Gyms", skills: ["Lifeguard", "Classes", "Front desk"] },
];

const skillColours = [
  "bg-board-yellow text-apron",
  "bg-board-blue text-white",
  "bg-board-green text-white",
];

const steps = [
  {
    title: "Say who’s out",
    text: "Tap their name, then pick the shift, the day or the week.",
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

const promises = [
  {
    title: "Offering is optional",
    text: "Staff can say when they’d like extra shifts. Between two equally good choices, the app picks the person who offered.",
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

const heading =
  "font-display text-[clamp(1.5rem,7.6vw,2.5rem)] leading-[1.12] text-balance lg:text-[clamp(2rem,2.9vw,2.625rem)]";

export default function Home() {
  return (
    <>
      <main>
        <HeroRota>
          <header className="flex items-center justify-between gap-6">
            <p className="flex items-center gap-2.5 font-display text-xl sm:text-2xl">
              <Mark className="size-8 sm:size-9" />
              Sam’s Out
            </p>
            <nav
              aria-label="Account"
              className="flex items-center gap-5 whitespace-nowrap text-base font-semibold sm:gap-6"
            >
              <Link className="py-2 underline-offset-4 hover:underline" href="/login">
                Log in
              </Link>
              <Link
                className="rounded-lg bg-apron px-4 py-2 font-bold text-white transition-colors hover:bg-apron-lift"
                href="/signup"
              >
                Sign up
              </Link>
            </nav>
          </header>
          <h1 className="pt-9 font-display text-[clamp(1.75rem,9vw,2.2rem)] leading-[1.05] tracking-[-0.01em] text-balance sm:text-[6.2vw] lg:pt-12 lg:text-[clamp(2.5rem,4.2vw,4rem)]">
            <span className="block">Sam can’t come in.</span>{" "}
            <span className="block">The rota sorts itself out.</span>
          </h1>
          <p className="max-w-[35rem] pt-4 text-xl text-pretty">
            For any team that works shifts. Find cover, see why it works, and know who to ring.
            Here’s one Friday at a cafe.
          </p>
        </HeroRota>

        <section className="bg-steel px-(--edge) py-16 lg:py-24">
          <h2 className={heading}>Works wherever people work shifts</h2>
          <p className="max-w-[35rem] pt-3 text-xl text-pretty">
            You name the skills each shift needs. It only suggests people who have them.
          </p>
          <ul className="mt-8 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:mt-10 lg:grid-cols-3 lg:gap-y-10">
            {workplaces.map(({ name, skills }) => (
              <li key={name} className="border-t border-apron/30 pt-4">
                <h3 className="text-2xl font-bold leading-tight">{name}</h3>
                <ul className="flex flex-wrap gap-1.5 pt-3 text-base font-bold">
                  {skills.map((skill, index) => (
                    <li key={skill} className={`rounded-md px-3 py-1.5 ${skillColours[index]}`}>
                      {skill}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>

        <section id="how" className="bg-board-yellow px-(--edge) py-16 lg:py-28">
          <div className="grid gap-10 lg:grid-cols-12 lg:gap-x-8">
            <div className="flex flex-col gap-8 lg:col-span-5 lg:gap-10">
              <h2 className={heading}>
                <span className="block">From “I can’t come in”</span> to covered
              </h2>
              <Image
                src={counter}
                alt="Two cafe staff serving at a busy counter"
                placeholder="blur"
                sizes="(min-width: 64rem) 40vw, 100vw"
                className="w-full rounded-xl object-cover lg:min-h-0 lg:flex-1"
              />
            </div>
            <ol className="lg:col-span-6 lg:col-start-7">
              {steps.map(({ title, text }, index) => (
                <li
                  key={title}
                  className="grid grid-cols-[3rem_1fr] items-baseline border-t border-apron/30 py-6 last:pb-0 lg:grid-cols-[4.5rem_1fr]"
                >
                  <span aria-hidden="true" className="font-display text-4xl leading-none">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="text-2xl font-bold leading-tight">{title}</h3>
                    <p className="max-w-[34rem] pt-1.5 text-pretty">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section
          id="rules"
          className="grid bg-apron text-white lg:grid-cols-[minmax(0,1fr)_46%]"
        >
          <Image
            src={kitchen}
            alt="A cook in a striped apron chopping onions in a cafe kitchen"
            placeholder="blur"
            sizes="(min-width: 64rem) 76vw, 112vw"
            className="h-72 w-full object-cover object-[60%_30%] sm:h-96 lg:order-last lg:h-full"
          />
          <div className="px-(--edge) py-16 lg:py-28 lg:pr-16">
            <h2 className={heading}>Six rules it never breaks</h2>
            <ul className="mt-8 border-b border-white/25 text-xl lg:mt-10">
              {rules.map((rule) => (
                <li key={rule} className="border-t border-white/25 py-3.5">
                  {rule}
                </li>
              ))}
            </ul>
            <p className="max-w-[34rem] pt-6 text-base text-pretty text-white/80">
              If a shift can’t be covered without breaking one, it stays open and you’re told what’s
              in the way. These are the app’s own rules, not legal advice.
            </p>
          </div>
        </section>

        <section className="px-(--edge) py-16 lg:py-28">
          <h2 className={heading}>It’s fine to say no</h2>
          <ul className="mt-8 grid gap-8 lg:mt-10 lg:grid-cols-3">
            {promises.map(({ title, text }) => (
              <li key={title} className="border-t border-apron/30 pt-5">
                <h3 className="text-2xl font-bold leading-tight">{title}</h3>
                <p className="max-w-[34rem] pt-1.5 text-pretty">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-apron text-white [--focus:#fff]">
          <Image
            src={team}
            alt="A team in aprons setting up behind the counter"
            placeholder="blur"
            sizes="(min-width: 64rem) 100vw, 134vw"
            className="h-[clamp(15rem,40vw,38rem)] w-full object-cover object-[35%_100%]"
          />
          <div className="flex flex-col items-start gap-8 px-(--edge) py-14 lg:flex-row lg:items-center lg:justify-between lg:py-20">
            <h2 className={heading}>
              <span className="block">Break this rota.</span> It fixes itself in front of you.
            </h2>
            <a
              href="#friday"
              className="flex min-h-14 items-center rounded-lg bg-board-yellow px-7 text-lg font-bold text-apron transition-colors hover:bg-white active:translate-y-px"
            >
              Try Friday’s rota
            </a>
          </div>
        </section>
      </main>

      <footer className="bg-apron px-(--edge) text-base text-white/80 [--focus:#fff]">
        <div className="flex flex-col gap-6 border-t border-white/25 py-10 lg:flex-row lg:items-center lg:gap-16">
          <p className="flex items-center gap-2.5 whitespace-nowrap font-display text-xl text-white">
            <Mark className="size-8" />
            Sam’s Out
          </p>
          <p className="max-w-[40rem] text-pretty">
            The example cafe, its staff and their phone numbers are made up. The people pictured come from
            public domain (CC0) photos and have no connection with Sam’s Out.
          </p>
          <nav
            aria-label="Footer"
            className="flex gap-7 whitespace-nowrap font-semibold text-white lg:ml-auto"
          >
            {links.map(({ href, label }) => (
              <a key={href} className="py-2 underline-offset-4 hover:underline" href={href}>
                {label}
              </a>
            ))}
          </nav>
        </div>
      </footer>
    </>
  );
}
