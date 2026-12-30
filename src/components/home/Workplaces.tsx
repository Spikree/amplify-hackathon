"use client";

import { useState } from "react";

type Workplace = {
  name: string;
  out: string;
  /** The skill the empty shift needs. Exactly one person below has it. */
  needs: string;
  hours: string;
  people: { name: string; skills: string[] }[];
};

/** Made-up teams. Skills are whatever a team calls them, so each workplace has its own. */
const workplaces: Workplace[] = [
  {
    name: "Warehouses",
    out: "Ash",
    needs: "Forklift",
    hours: "06:00–14:00",
    people: [
      { name: "Lee", skills: ["Packing", "Loading"] },
      { name: "Priya", skills: ["Forklift", "Loading"] },
      { name: "Dom", skills: ["Packing"] },
    ],
  },
  {
    name: "Shops",
    out: "Nia",
    needs: "Keys",
    hours: "08:30–16:30",
    people: [
      { name: "Omar", skills: ["Keys", "Till"] },
      { name: "Beth", skills: ["Till", "Stockroom"] },
      { name: "Kit", skills: ["Stockroom"] },
    ],
  },
  {
    name: "Salons",
    out: "Remy",
    needs: "Colour",
    hours: "10:00–18:00",
    people: [
      { name: "Tess", skills: ["Cutting"] },
      { name: "Noor", skills: ["Front desk", "Cutting"] },
      { name: "Eli", skills: ["Colour", "Cutting"] },
    ],
  },
  {
    name: "Care homes",
    out: "Grace",
    needs: "Medication",
    hours: "07:00–15:00",
    people: [
      { name: "Ivan", skills: ["First aid", "Kitchen"] },
      { name: "Maya", skills: ["Medication", "First aid"] },
      { name: "Joss", skills: ["Kitchen"] },
    ],
  },
  {
    name: "Gyms",
    out: "Finn",
    needs: "Lifeguard",
    hours: "12:00–20:00",
    people: [
      { name: "Zara", skills: ["Lifeguard", "Classes"] },
      { name: "Cole", skills: ["Front desk"] },
      { name: "Wren", skills: ["Classes", "Front desk"] },
    ],
  },
  {
    name: "Cafes",
    out: "Sam",
    needs: "Kitchen",
    hours: "07:30–14:00",
    people: [
      { name: "Robin", skills: ["Till"] },
      { name: "Charlie", skills: ["Till", "Keys"] },
      { name: "Alex", skills: ["Kitchen", "Till"] },
    ],
  },
];

export function Workplaces({ headingClass }: { headingClass: string }) {
  const [chosen, setChosen] = useState(workplaces[0]);
  const { name, out, needs, hours, people } = chosen;
  const cover = people.find(({ skills }) => skills.includes(needs));

  return (
    <section className="bg-steel px-(--edge) py-16 lg:py-24">
      <div className="grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-x-8">
        <div className="lg:col-span-5">
          <h2 className={headingClass}>Works wherever people work shifts</h2>
          <p className="pt-3 text-xl text-pretty">
            You name the skills each shift needs. It only suggests people who have them.
          </p>
          <fieldset className="-ml-3 mt-6 flex flex-wrap gap-x-1 gap-y-1.5 lg:-ml-4 lg:mt-8 lg:flex-col lg:items-start">
            <legend className="sr-only">Choose a workplace</legend>
            {workplaces.map((workplace) => (
              <label
                key={workplace.name}
                className="cursor-pointer rounded-lg px-3 py-1.5 font-display text-xl leading-tight transition-colors hover:bg-counter has-checked:bg-board-yellow has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-apron lg:px-4 lg:text-3xl"
              >
                <input
                  type="radio"
                  name="workplace"
                  className="sr-only"
                  checked={workplace === chosen}
                  onChange={() => setChosen(workplace)}
                />
                {workplace.name}
              </label>
            ))}
          </fieldset>
        </div>

        <div className="overflow-hidden rounded-xl border border-apron/15 bg-white shadow-board lg:col-span-7">
          <ul key={name} className="px-4 sm:px-6">
            <Row name={out} skills={[needs]} needs={needs} faded>
              <div className="apron-stripe flex h-14 items-center justify-center rounded-md [--stripe:10px]">
                <span className="bg-apron px-3 py-1 text-base font-bold text-white">Out today</span>
              </div>
            </Row>
            {people.map((person) => (
              <Row key={person.name} name={person.name} skills={person.skills} needs={needs}>
                {person === cover ? (
                  <div className="overflow-hidden rounded-md">
                    <p className="step-in flex h-14 flex-col justify-center rounded-md bg-board-yellow px-4 text-base leading-tight ring-[3px] ring-inset ring-apron">
                      <strong>
                        {needs}, was {out}’s
                      </strong>
                      {hours}
                    </p>
                  </div>
                ) : (
                  <p className="text-base text-apron-soft sm:pl-4">Can’t cover this one</p>
                )}
              </Row>
            ))}
          </ul>
          <p
            aria-live="polite"
            className="border-t border-apron/15 bg-steel px-4 py-4 text-pretty sm:px-6"
          >
            {out}’s shift needs the <strong>{needs.toLowerCase()}</strong> skill. {cover?.name} has
            it, so ring {cover?.name}.
          </p>
        </div>
      </div>
    </section>
  );
}

function Row({
  name,
  skills,
  needs,
  faded = false,
  children,
}: {
  name: string;
  skills: string[];
  needs: string;
  faded?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="grid gap-2 border-t border-apron/15 py-3.5 first:border-t-0 sm:min-h-22 sm:grid-cols-2 sm:items-center">
      <div>
        <p className={`text-xl font-bold leading-tight ${faded ? "text-apron-soft" : ""}`}>
          {name}
        </p>
        <ul className="flex flex-wrap gap-1.5 pt-1.5 text-base leading-tight">
          {skills.map((skill) => (
            <li
              key={skill}
              className={`rounded px-2 py-0.5 ${
                skill === needs && !faded
                  ? "bg-board-yellow font-bold"
                  : "bg-apron/8 text-apron-soft"
              }`}
            >
              {skill}
            </li>
          ))}
        </ul>
      </div>
      {children}
    </li>
  );
}
