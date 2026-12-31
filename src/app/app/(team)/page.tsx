import { ArrowRight, Check, CircleCheck, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Face } from "@/components/team/Face";
import { PageHeader } from "@/components/team/PageHeader";
import { ShowMore } from "@/components/team/ShowMore";
import { asHours, people } from "@/components/team/words";
import { Button } from "@/components/ui/button";
import { requireTeam, type Team } from "@/server/team";

export const metadata: Metadata = { title: "Overview | Covered" };

const card = "rounded-xl bg-card shadow-card";

export default async function Page() {
  const team = await requireTeam();
  const { skills, staff } = team;
  const holders = new Map(
    skills.map(({ id }) => [
      id,
      staff.filter((person) => person.staff_skills.some(({ skill_id }) => skill_id === id)),
    ]),
  );
  const backedUp = skills.filter(({ id }) => holders.get(id)!.length > 1).length;
  const hours = asHours(staff.reduce((sum, person) => sum + person.max_week_minutes, 0));
  const canAsk = staff.filter((person) => person.contact_agreed_at).length;
  const ready = skills.length > 0 && staff.some((person) => person.staff_skills.length > 0);

  return (
    <>
      <PageHeader title="Overview" description="Who can do what, and where you’re short of cover.">
        <Button asChild>
          <Link href="/app/staff">Manage staff</Link>
        </Button>
      </PageHeader>
      <dl className={`grid grid-cols-2 lg:grid-cols-4 ${card}`}>
        <Stat label="Staff" value={staff.length} note={`${canAsk} OK to ask about cover`} />
        <Stat label="Skills" value={skills.length} note="Needed on your shifts" />
        <Stat
          label="Skills with backup"
          value={`${backedUp} of ${skills.length}`}
          note="Two or more people have them"
        />
        <Stat
          label="Hours available"
          value={hours.toLocaleString("en-GB")}
          note="Most your team can work in a week"
        />
      </dl>
      {ready ? (
        <div className="grid items-start gap-4 pt-4 xl:grid-cols-[1fr_20rem]">
          <WhoCanDoWhat team={team} holders={holders} />
          <Attention team={team} holders={holders} />
        </div>
      ) : (
        <Setup team={team} />
      )}
    </>
  );
}

function Stat({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return (
    <div className="flex flex-col p-4 sm:p-5">
      <dt className="font-medium">{label}</dt>
      <dd className="pt-2">
        <span className="text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
        <span className="block pt-0.5 text-muted-foreground">{note}</span>
      </dd>
    </div>
  );
}

type Holders = Map<string, Team["staff"]>;

/** Every person against every skill. A yellow column has nobody spare. */
function WhoCanDoWhat({ team: { skills, staff }, holders }: { team: Team; holders: Holders }) {
  const thin = (id: string) => 
    // Solid colours, because the headings and totals stay put while people scroll behind them.
    holders.get(id)!.length < 2
      ? "bg-[color-mix(in_srgb,var(--color-board-yellow)_20%,white)]"
      : "bg-card";
  return (
    <section className={`min-w-0 ${card}`}>
      <div className="p-4 pb-3 sm:p-5 sm:pb-3">
        <h2 className="text-base font-semibold">Who can do what</h2>
        <p className="text-muted-foreground">Yellow means nobody could cover for that person.</p>
      </div>
      {/* Focusable, so it can be scrolled with the keyboard. `relative` keeps hidden text inside. */}
      <div tabIndex={0} role="region" aria-label="Who can do what" className="relative mb-2 max-h-[70svh] overflow-auto">
        <table className="w-full border-separate border-spacing-0">
          <thead>
            <tr>
              <th scope="col" className="sticky top-0 left-0 z-30 bg-card py-2 pl-4 sm:pl-5">
                <span className="sr-only">Person</span>
              </th>
              {skills.map(({ id, name }) => (
                <th
                  key={id}
                  scope="col"
                  className={`sticky top-0 z-20 min-w-20 px-2 py-2.5 text-center font-medium ${thin(id)}`}
                >
                  <span className="mx-auto block max-w-28 break-words">{name}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {staff.map((person) => (
              <tr key={person.id}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-t bg-card py-2 pr-3 pl-4 text-left font-medium sm:pl-5"
                >
                  <span className="flex items-center gap-2.5">
                    <Face small name={person.display_name} />
                    <span className="max-w-24 truncate sm:max-w-44">{person.display_name}</span>
                  </span>
                </th>
                {skills.map(({ id }) => (
                  <td key={id} className={`border-t text-center ${thin(id)}`}>
                    {holders.get(id)!.includes(person) ? (
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary text-white">
                        <Check className="size-3.5" strokeWidth={3} aria-label="Yes" />
                      </span>
                    ) : (
                      <span className="sr-only">No</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th
                scope="row"
                className="sticky bottom-0 left-0 z-30 border-t bg-card py-3 pl-4 text-left font-normal text-muted-foreground sm:pl-5"
              >
                Total
              </th>
              {skills.map(({ id }) => (
                <td
                  key={id}
                  className={`sticky bottom-0 z-20 border-t text-center font-semibold tabular-nums ${thin(id)}`}
                >
                  {holders.get(id)!.length}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function Attention({ team: { skills, staff }, holders }: { team: Team; holders: Holders }) {
  const nobody = skills.filter(({ id }) => holders.get(id)!.length === 0);
  const onlyOne = skills.filter(({ id }) => holders.get(id)!.length === 1);
  // The most urgent first, because a long list is cut short.
  const items = [
    ...nobody.map(({ id, name }) => ({
      key: id,
      title: `Nobody has ${name}`,
      text: "Shifts that need it can’t be filled.",
    })),
    ...[
      {
        key: "skills",
        count: staff.filter((person) => !person.staff_skills.length).length,
        title: "without any skills",
        text: "They can’t be put on a shift yet.",
      },
      {
        key: "contact",
        count: staff.filter((person) => !person.phone && !person.email).length,
        title: "without contact details",
        text: "You’d have no way to reach them.",
      },
    ].flatMap(({ key, count, title, text }) =>
      count ? { key, title: `${people(count)} ${title}`, text } : [],
    ),
    ...onlyOne.map(({ id, name }) => ({
      key: id,
      title: `Only ${holders.get(id)![0].display_name} has ${name}`,
      text: "Train one more person for backup.",
    })),
  ];
  return (
    <section className={`min-w-0 ${card}`}>
      <h2 className="p-4 pb-2 text-base font-semibold sm:p-5 sm:pb-2">Needs attention</h2>
      {items.length ? (
        <ul className="pb-2">
          <ShowMore
            most={6}
            title="Needs attention"
            count={`${items.length} things to sort out`}
            as="li"
            className="block px-4 py-2.5 sm:px-5"
          >
            {items.map(({ key, title, text }) => (
              <li key={key}>
                <Link
                  href="/app/staff"
                  className="flex gap-3 px-4 py-2.5 transition-colors hover:bg-muted sm:px-5"
                >
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#a87900]" />
                  <span className="min-w-0">
                    <span className="block font-medium break-words">{title}</span>
                    <span className="text-muted-foreground">{text}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ShowMore>
        </ul>
      ) : (
        <p className="flex gap-3 px-4 pb-5 sm:px-5">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-board-green" />
          Every skill has backup, and you can reach everyone.
        </p>
      )}
    </section>
  );
}

function Setup({ team: { skills, staff } }: { team: Team }) {
  const steps = [
    {
      done: skills.length > 0,
      title: "Add the skills your shifts need",
      text: "Like Kitchen, Forklift or Keys.",
      href: "/app/skills",
    },
    {
      done: staff.length > 0,
      title: "Add your staff",
      text: "Names, contact details and weekly limits.",
      href: "/app/staff",
    },
    {
      done: staff.some((person) => person.staff_skills.length > 0),
      title: "Choose who has which skills",
      text: "So only the right people are asked to cover.",
      href: "/app/staff",
    },
  ];
  const done = steps.filter((step) => step.done).length;
  return (
    <section className={`mt-4 ${card}`}>
      <div className="p-4 sm:p-5">
        <h2 className="text-base font-semibold">Finish setting up</h2>
        <p className="text-muted-foreground">
          {done} of {steps.length} done
        </p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
          <div
            className="h-full rounded-full bg-board-green"
            style={{ width: `${(done / steps.length) * 100}%` }}
          />
        </div>
      </div>
      <ol className="pb-2">
        {steps.map(({ done, title, text, href }) => (
          <li key={title}>
            <Link
              href={href}
              className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-muted sm:px-5"
            >
              {done ? (
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-board-green text-white">
                  <Check className="size-3.5" strokeWidth={3} aria-label="Done" />
                </span>
              ) : (
                <span className="size-6 shrink-0 rounded-full border-2 border-input" />
              )}
              <span className="min-w-0 flex-1">
                <span className={`block font-medium ${done ? "text-muted-foreground" : ""}`}>
                  {title}
                </span>
                <span className="text-muted-foreground">{text}</span>
              </span>
              {!done && <ArrowRight className="size-4 shrink-0 text-muted-foreground" />}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
