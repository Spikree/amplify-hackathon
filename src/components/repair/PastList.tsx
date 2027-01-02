"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { useApp } from "@/components/app/App";
import { ShowMore } from "@/components/team/ShowMore";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { mostPast } from "@/repair/saved";

/** One time cover was needed, already in words. */
type Past = {
  id: string;
  openedAt: number;
  about: string;
  when: string;
  result: string;
  steps: { at: string; time: string; text: string }[];
};

const HOUR = 60 * 60 * 1000;
const periods = [
  { name: "24 hours", hours: 24 },
  { name: "week", hours: 7 * 24 },
  { name: "2 weeks", hours: 14 * 24 },
  { name: "90 days", hours: 90 * 24 },
];

/** The newest few. The rest are in a pop-up, where they can be narrowed down by when they happened. */
export function PastList({ title, past }: { title: string; past: Past[] }) {
  const { now } = useApp();
  const [period, setPeriod] = useState<{ name: string; since: number } | null>(null);
  const shown = period ? past.filter(({ openedAt }) => openedAt >= period.since) : past;

  function choose(name: string) {
    const picked = periods.find((period) => period.name === name);
    setPeriod(picked ? { name, since: now() - picked.hours * HOUR } : null);
  }

  return (
    <ul className="py-1.5">
      <ShowMore
        most={5}
        title={title}
        count={
          // Older ones aren't loaded, so a full list can't promise that it's all of them.
          period && shown.length < mostPast
            ? `${shown.length} ${shown.length === 1 ? "time" : "times"} in the past ${period.name}`
            : `The last ${shown.length} times`
        }
        tools={
          <NativeSelect
            aria-label="Show"
            className="mt-2"
            value={period?.name ?? ""}
            onChange={(event) => choose(event.target.value)}
          >
            <NativeSelectOption value="">Any time</NativeSelectOption>
            {periods.map(({ name }) => (
              <NativeSelectOption key={name} value={name}>
                Past {name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        }
        list={
          shown.length ? (
            shown.map(row)
          ) : (
            <li className="px-5 py-3 text-muted-foreground">You didn’t need cover in the past {period?.name}.</li>
          )
        }
        as="li"
        className="block px-5 py-3"
      >
        {past.map(row)}
      </ShowMore>
    </ul>
  );
}

const row = ({ id, about, when, result, steps }: Past) => (
  <li key={id}>
    <details className="group">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-5 py-3 leading-snug -outline-offset-3 transition-colors hover:bg-accent [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold wrap-anywhere">{about}</span>
          <span className="block text-sm text-muted-foreground">{when}</span>
          <span className="block text-sm">{result}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
        />
      </summary>
      <ol className="px-5 pb-3 text-sm leading-snug">
        {steps.map(({ at, time, text }, i) => (
          <li key={i} className="flex gap-3 border-t py-1.5">
            <time dateTime={at} className="w-22 shrink-0 text-muted-foreground tabular-nums">
              {time}
            </time>
            <span className="min-w-0 wrap-anywhere">{text}</span>
          </li>
        ))}
      </ol>
    </details>
  </li>
);
