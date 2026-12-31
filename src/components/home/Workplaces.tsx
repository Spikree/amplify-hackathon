"use client";

import { useState, type ReactNode } from "react";
import { Play } from "./Play";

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

export function Workplaces() {
  const [chosen, setChosen] = useState(workplaces[0]);
  const { name, out, needs, hours, people } = chosen;
  const cover = people.find(({ skills }) => skills.includes(needs));

  return (
    <section className="bg-muted py-28 lg:py-36">
      <div className="wrap">
        <h2 className="mx-auto max-w-[36rem] text-center text-title text-balance">
          Works wherever people work shifts.
        </h2>
        <p className="mx-auto max-w-[32rem] pt-4 text-center text-lg text-balance text-muted-foreground">
          You name the skills each shift needs. It only suggests people who have them.
        </p>
        <fieldset className="mx-auto mt-10 flex max-sm:mt-14 w-fit flex-wrap justify-center gap-1 rounded-4xl bg-secondary p-3 lg:rounded-full lg:p-1.5">
          <legend className="sr-only">Choose a workplace</legend>
          {workplaces.map((workplace) => (
            <label
              key={workplace.name}
              className="flex h-11 cursor-pointer items-center rounded-full px-4 font-semibold transition-colors hover:bg-accent has-checked:bg-background has-checked:shadow-sm has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring sm:px-5"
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

        <Play className="mx-auto mt-6 max-sm:mt-8 max-w-[48rem] rounded-3xl bg-background p-5 shadow-window sm:p-8">
          <ul key={name}>
            <Row name={out} skills={[needs]} needs={needs} faded>
              <p className="hatch flex h-13 items-center justify-center rounded-xl">
                <span className="rounded-full bg-background px-3 py-1 text-sm font-semibold">
                  Out today
                </span>
              </p>
            </Row>
            {people.map((person) => (
              <Row key={person.name} name={person.name} skills={person.skills} needs={needs}>
                {person === cover ? (
                  <div className="overflow-hidden rounded-xl">
                    <p className="step-in flex h-13 flex-col justify-center rounded-xl bg-shift-yellow px-4 text-sm leading-tight ring-2 ring-foreground ring-inset">
                      <strong className="font-semibold">
                        {needs}, was {out}’s
                      </strong>
                      {hours}
                    </p>
                  </div>
                ) : (
                  <p className="text-muted-foreground sm:pl-4">Can’t cover this one</p>
                )}
              </Row>
            ))}
          </ul>
          <p aria-live="polite" className="mt-4 rounded-2xl bg-muted px-5 py-4 text-pretty">
            {out}’s shift needs the <strong>{needs.toLowerCase()}</strong> skill. {cover?.name} has
            it, so ring {cover?.name}.
          </p>
        </Play>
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
  children: ReactNode;
}) {
  return (
    <li className="grid gap-2 border-b py-4 first:pt-0 sm:min-h-21 sm:grid-cols-2 sm:items-center">
      <div>
        <p className={`text-lg leading-tight font-semibold ${faded ? "text-muted-foreground" : ""}`}>
          {name}
        </p>
        <ul className="flex flex-wrap gap-1.5 pt-1.5 text-sm font-medium">
          {skills.map((skill) => (
            <li
              key={skill}
              className={`rounded-full px-2.5 py-0.5 ${
                skill === needs && !faded ? "bg-shift-yellow" : "bg-muted text-muted-foreground"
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
