"use client";

import { GripVertical, Search, Undo2 } from "lucide-react";
import { useState } from "react";
import { AppLink } from "@/components/app/App";
import { Face } from "@/components/team/Face";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDays, dayAt, dayNames } from "@/rota/time";
import { inHours, list, skillName, type RotaPerson, type RotaTeam } from "@/rota/week";
import type { Id } from "@/solver/types";
import { colourOf } from "./colours";

/** Search only appears once a list is longer than this. */
const LONG_LIST = 10;
/** The most skills to show as squares before the rest become a number. */
const MOST_SKILLS = 4;

/** The days someone is away this week, like "Mon and Fri" or "Mon to Thu". */
function daysAway({ away }: RotaPerson, week: string, zone: string) {
  const days = dayNames.flatMap((_, day) => {
    const date = addDays(week, day);
    return away.some(({ start, end }) => dayAt(start, zone) <= date && date < dayAt(end, zone)) ? day : [];
  });
  const names = days.map((day) => dayNames[day].slice(0, 3));
  if (days.length === 7) return "all week";
  const inARow = days.length > 2 && days.at(-1)! - days[0] === days.length - 1;
  return inARow ? `${names[0]} to ${names.at(-1)}` : list(names);
}

/**
 * Everyone who can go on the rota. Drag a name onto the week, or press one and then their
 * shifts. It sits beside the week on a wide screen, and along the bottom on smaller ones.
 */
export function TeamPanel({
  team,
  week,
  minutes,
  picked,
  shift,
  saving,
  onPick,
  onEdit,
  onUndo,
}: {
  team: RotaTeam;
  week: string;
  /** Everyone's planned minutes this week. */
  minutes: Map<Id, number>;
  picked?: Id;
  /** The shift that was tapped, in words. */
  shift?: string;
  saving: boolean;
  /** Pressing whoever is already picked lets go of them. */
  onPick: (staffId: Id) => void;
  /** Opens the shift that was tapped. */
  onEdit: () => void;
  /** Left out when there's nothing to undo. */
  onUndo?: () => void;
}) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const shown = team.staff.filter(({ name }) => name.toLowerCase().includes(wanted));
  const long = team.staff.length > LONG_LIST;

  return (
    <section
      data-team
      aria-label="Team"
      className="min-w-0 rounded-3xl bg-muted p-2 select-none max-xl:sticky max-xl:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-xl:z-40 max-xl:order-last max-xl:shadow-window max-xl:ring-1 max-xl:ring-border xl:sticky xl:top-21 xl:flex xl:max-h-[calc(100svh-6.5rem)] xl:flex-col"
    >
      <div className="flex items-center gap-x-2 gap-y-1 px-2 pb-2 xl:grid xl:grid-cols-[1fr_auto] xl:px-3 xl:pt-3 xl:pb-3">
        <h2 className="text-heading max-xl:sr-only">Team</h2>
        <p
          className={`min-w-0 flex-1 text-sm leading-snug text-muted-foreground xl:order-1 ${picked || shift ? "" : "xl:col-span-2"}`}
        >
          {shift ? (
            <>
              <strong className="block font-semibold text-foreground">{shift}</strong>
              Drag an end to resize.
            </>
          ) : picked ? (
            <>
              Now choose their shifts<span className="max-sm:hidden">, or any empty time</span>.
            </>
          ) : (
            <>
              <span className="max-sm:hidden">Drag someone onto the week, or pick </span>
              <span className="sm:hidden">Pick </span>a name and then their shifts.
            </>
          )}
        </p>
        {shift && (
          <Button size="sm" className="xl:order-1" onClick={onEdit}>
            Edit
          </Button>
        )}
        {picked && (
          <Button size="sm" className="xl:order-1" onClick={() => onPick(picked)}>
            Done
          </Button>
        )}
        <Button size="sm" variant="secondary" disabled={!onUndo} onClick={onUndo}>
          <Undo2 /> Undo
        </Button>
      </div>
      {team.staff.length === 0 && (
        <p className="px-3 pt-1 pb-3">
          <AppLink href="/app/staff" className="font-semibold underline underline-offset-4">
            Add your staff
          </AppLink>{" "}
          to put them on shifts.
        </p>
      )}
      {long && (
        <a
          href="#week"
          className="sr-only rounded-full bg-primary px-4 py-2 font-semibold text-primary-foreground focus:not-sr-only focus:absolute focus:-top-4 focus:left-4 focus:z-10"
        >
          Skip to the week
        </a>
      )}
      <div className="flex items-center gap-1 xl:min-h-0 xl:flex-col xl:items-stretch">
        {long && (
          // Along the bottom it's only as big as its icon, until it's used.
          <div className="relative shrink-0 p-1 transition-[width] max-xl:w-13 max-xl:focus-within:w-44 max-xl:has-[input:not(:placeholder-shown)]:w-44">
            <Search className="pointer-events-none absolute top-1/2 left-4.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search the team"
              placeholder="Search the team"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="rounded-full border-transparent bg-background pr-3 pl-11"
            />
          </div>
        )}
        {/* The space around it is for the outline of whoever has the focus. */}
        <ul className="flex min-w-0 flex-1 gap-1.5 overflow-auto p-1 xl:min-h-0 xl:flex-col">
          {shown.map((person) => (
            <Person
              key={person.id}
              team={team}
              person={person}
              minutes={minutes.get(person.id) ?? 0}
              away={daysAway(person, week, team.zone)}
              picked={picked === person.id}
              onPick={() => onPick(person.id)}
            />
          ))}
          {wanted && !shown.length && <li className="self-center p-2">Nobody matches. Try another name.</li>}
        </ul>
      </div>
      <p className="px-3 pt-2 pb-2 text-sm text-muted-foreground max-xl:hidden">
        {saving ? "Saving…" : "Changes save by themselves."}
      </p>
    </section>
  );
}

function Person({
  team,
  person: { id, name, skillIds, maxWeekMinutes },
  minutes,
  away,
  picked,
  onPick,
}: {
  team: RotaTeam;
  person: RotaPerson;
  minutes: number;
  away: string;
  picked: boolean;
  onPick: () => void;
}) {
  const skills = team.skills.filter((skill) => skillIds.includes(skill.id));
  const extra = skills.length - MOST_SKILLS;
  return (
    <li className="min-w-0 shrink-0 max-xl:max-w-56">
      <button
        type="button"
        data-person={id}
        aria-pressed={picked}
        onClick={onPick}
        className="group relative flex w-full cursor-grab max-xl:h-full touch-pan-x items-center gap-2 rounded-2xl bg-background p-2 text-left transition-shadow [-webkit-touch-callout:none] hover:shadow-window aria-pressed:bg-primary aria-pressed:text-primary-foreground xl:touch-pan-y"
      >
        <GripVertical
          aria-hidden="true"
          className="-mr-1 size-4 shrink-0 text-muted-foreground group-aria-pressed:text-primary-foreground max-xl:hidden"
        />
        <Face name={name} small />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate leading-tight font-semibold">{name}</span>
            <span className="flex shrink-0 items-center gap-0.5">
              {/* The same colours as the shifts, to match people to them at a glance. */}
              {skills.slice(0, extra > 1 ? MOST_SKILLS : undefined).map((skill) => (
                <span key={skill.id} className={`size-2 rounded-[2px] ${colourOf(team, skill.id)}`} />
              ))}
              {extra > 1 && <span className="pl-0.5 text-xs">+{extra}</span>}
            </span>
          </span>
          <span className="sr-only">
            , {skills.length ? list(skills.map((skill) => skillName(team, skill.id))) : "no skills"},
          </span>{" "}
          <span className="block text-sm leading-snug whitespace-nowrap text-muted-foreground group-aria-pressed:text-primary-foreground">
            {inHours(minutes)} of {inHours(maxWeekMinutes)} hours
          </span>
          {away && <span className="block text-sm leading-snug">Away {away}</span>}
          <span
            aria-hidden="true"
            className="mt-1 block h-1 overflow-hidden rounded-full bg-foreground/10 group-aria-pressed:bg-white/30"
          >
            <span
              style={{ width: `${Math.min(100, (minutes / (maxWeekMinutes || 1)) * 100)}%` }}
              className={`block h-full rounded-full transition-[width] group-aria-pressed:bg-white ${
                minutes > maxWeekMinutes ? "bg-shift-red" : "bg-foreground"
              }`}
            />
          </span>
        </span>
      </button>
    </li>
  );
}
