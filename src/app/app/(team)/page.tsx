import { ArrowRight, Check, CircleCheck, TriangleAlert, UserRoundX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { OutNotice } from "@/components/repair/OutNotice";
import { PastRepairs } from "@/components/repair/PastRepairs";
import { linkTo } from "@/components/rota/WeekHeader";
import { Face } from "@/components/team/Face";
import { Loading } from "@/components/team/Loading";
import { PageHeader } from "@/components/team/PageHeader";
import { ShowMore } from "@/components/team/ShowMore";
import { asHours, people } from "@/components/team/words";
import { Tray } from "@/components/Tray";
import { Button } from "@/components/ui/button";
import { weeksOf } from "@/repair/saved";
import { namesOf, needWords } from "@/repair/team";
import { getOpenRepair, getPastRepairs } from "@/server/repairs";
import { requireTeam, type Team } from "@/server/team";

export const metadata: Metadata = { title: "Overview | Covered" };

export default function Page() {
  return (
    <Suspense fallback={<Loading title="Overview" />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  const [team, open, past] = await Promise.all([requireTeam(), getOpenRepair(), getPastRepairs()]);
  const { skills, staff, timezone } = team;
  const nameOf = namesOf(staff.map(({ id, display_name }) => ({ id, name: display_name })));
  const agreed = new Set(open?.answers.flatMap(({ staffId, reply }) => (reply === "yes" ? staffId : []))).size;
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
        <div className="flex flex-wrap gap-2">
          {ready && (
            <Button asChild variant="secondary">
              <Link href="/app/rota?out">
                <UserRoundX /> Someone’s out
              </Link>
            </Button>
          )}
          <Button asChild>
            <Link href="/app/rota">Open rota</Link>
          </Button>
        </div>
      </PageHeader>
      {open && (
        <OutNotice
          title={needWords(open, nameOf, skills, timezone)}
          button={
            <Button asChild size="sm">
              <Link href={linkTo(weeksOf(open, timezone)[0])}>Find cover</Link>
            </Button>
          }
        >
          <p>{agreed ? `${people(agreed)} said yes so far.` : "Nobody has said yes to covering yet."}</p>
        </OutNotice>
      )}
      <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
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
        <div className="grid items-start gap-4 pt-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <WhoCanDoWhat team={team} holders={holders} />
          <div className="grid min-w-0 gap-4">
            <Attention team={team} holders={holders} />
            {past.length > 0 && <PastRepairs past={past} nameOf={nameOf} zone={timezone} />}
          </div>
        </div>
      ) : (
        <Setup team={team} />
      )}
    </>
  );
}

function Stat({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return (
    <div className="flex flex-col rounded-3xl bg-muted p-5 sm:p-6">
      <dt className="font-semibold">{label}</dt>
      <dd className="flex flex-1 flex-col pt-3">
        <span className="text-title">{value}</span>
        <span className="mt-auto pt-4 text-sm text-muted-foreground">{note}</span>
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
      ? "bg-[color-mix(in_srgb,var(--color-shift-yellow)_22%,white)]"
      : "bg-background";
  return (
    <Tray title="Who can do what" note="Yellow means nobody could cover for that person.">
      {/* Focusable, so it can be scrolled with the keyboard. `relative` keeps hidden text inside. */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Who can do what"
        className="relative max-h-[70svh] overflow-auto rounded-2xl -outline-offset-3"
      >
        <table className="w-full border-separate border-spacing-0 text-[0.9375rem]">
          <thead>
            <tr>
              <th scope="col" className="sticky top-0 left-0 z-30 bg-background py-2 pl-4 sm:pl-5">
                <span className="sr-only">Person</span>
              </th>
              {skills.map(({ id, name }) => (
                <th
                  key={id}
                  scope="col"
                  className={`sticky top-0 z-20 min-w-22 px-2 py-4 text-center text-sm font-semibold ${thin(id)}`}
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
                  className="sticky left-0 z-10 border-t bg-background py-2.5 pr-3 pl-4 text-left font-medium sm:pl-5"
                >
                  <span className="flex items-center gap-2.5">
                    <Face small name={person.display_name} />
                    <span className="max-w-24 truncate sm:max-w-44">{person.display_name}</span>
                  </span>
                </th>
                {skills.map(({ id }) => (
                  <td key={id} className={`border-t text-center ${thin(id)}`}>
                    {holders.get(id)!.includes(person) ? (
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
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
                className="sticky bottom-0 left-0 z-30 border-t bg-background py-3.5 pl-4 text-left font-normal text-muted-foreground sm:pl-5"
              >
                Total
              </th>
              {skills.map(({ id }) => (
                <td
                  key={id}
                  className={`sticky bottom-0 z-20 border-t text-center font-semibold ${thin(id)}`}
                >
                  {holders.get(id)!.length}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </Tray>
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
    <Tray title="Needs attention">
      {items.length ? (
        <ul className="py-1.5">
          <ShowMore
            most={6}
            title="Needs attention"
            count={`${items.length} things to sort out`}
            as="li"
            className="block px-5 py-3"
          >
            {items.map(({ key, title, text }) => (
              <li key={key}>
                <Link
                  href="/app/staff"
                  className="flex gap-3 px-5 py-3 leading-snug -outline-offset-3 transition-colors hover:bg-accent"
                >
                  <TriangleAlert className="mt-0.5 size-5 shrink-0 fill-shift-yellow" strokeWidth={1.75} />
                  <span className="min-w-0">
                    <span className="block font-semibold break-words">{title}</span>
                    <span className="text-sm text-muted-foreground">{text}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ShowMore>
        </ul>
      ) : (
        <p className="flex gap-3 p-5 leading-snug">
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-shift-green" />
          Every skill has backup, and you can reach everyone.
        </p>
      )}
    </Tray>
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
    <Tray title="Finish setting up" note={`${done} of ${steps.length} done`} className="mt-4">
      <ol className="py-1.5">
        {steps.map(({ done, title, text, href }) => (
          <li key={title}>
            <Link
              href={href}
              className="flex items-center gap-4 px-5 py-4 -outline-offset-3 transition-colors hover:bg-accent"
            >
              {done ? (
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-shift-green text-white">
                  <Check className="size-3.5" strokeWidth={3} aria-label="Done" />
                </span>
              ) : (
                <span className="size-6 shrink-0 rounded-full border border-input" />
              )}
              <span className="min-w-0 flex-1">
                <span className={`block font-semibold ${done ? "text-muted-foreground" : ""}`}>
                  {title}
                </span>
                <span className="text-muted-foreground">{text}</span>
              </span>
              {!done && <ArrowRight className="size-4 shrink-0 text-muted-foreground" />}
            </Link>
          </li>
        ))}
      </ol>
    </Tray>
  );
}
