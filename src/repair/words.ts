import { groupBy, hourCount, inHours, list, restWords } from "@/rota/week";
import type { Blocker, Change, Id, Reason, Repair, RuleCode } from "@/solver/types";
import { tradesIn, type GivenUp } from "./calls";

/**
 * Says what a repair needs, in plain words. The solver only gives facts, and these are the same
 * for the demo and a real rota.
 */

/** How one team talks. The demo knows what its cafe's skills mean, but a real team names its own. */
export type Voice = {
  nameOf: (staffId: Id) => string;
  /** "Till on Monday, 9am to 5pm" */
  shiftName: (shiftId: Id) => string;
  /** The same for several. "Till on Monday and Tuesday, 9am to 5pm" counts as one name. */
  shiftNames: (shiftIds: Id[]) => string[];
  /** "has Till and Keys" */
  has: (skillIds: Id[]) => string;
  /** What someone is missing for a shift: "Doesn’t have Till" */
  lacks: (skillIds: Id[]) => string;
  minRestMinutes: number;
};

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const units = [
  ["day", 86_400],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
] as const;

/** "12 minutes 5 seconds", with nothing smaller than the second part. */
export function duration(ms: number) {
  let left = Math.max(1, Math.round(ms / 1000));
  const first = units.findIndex(([, seconds]) => left >= seconds);
  return units
    .slice(first, first + 2)
    .flatMap(([unit, seconds]) => {
      const whole = Math.floor(left / seconds);
      left -= whole * seconds;
      return whole ? count(whole, unit) : [];
    })
    .join(" ");
}

/** The changes in the order they make sense: soonest first, each followed by whoever covers the cover. */
export function inOrder({ changes }: Repair, startOf: (shiftId: Id) => number): Change[] {
  const soonest = [...changes].sort((a, b) => startOf(a.shiftId) - startOf(b.shiftId));
  const gainers = new Set(changes.map(({ to }) => to));
  const ordered: Change[] = [];
  const add = (change: Change) => {
    if (ordered.includes(change)) return;
    ordered.push(change);
    soonest.filter(({ from }) => from === change.to).forEach(add);
  };
  soonest.filter(({ from }) => !from || !gainers.has(from)).forEach(add);
  soonest.forEach(add);
  return ordered;
}

/**
 * Puts shifts together when one sentence can say them all: "Till on Monday and Tuesday, 9am to 5pm".
 * `about` is whatever else has to be the same.
 */
export function together<T>(
  { shiftName, shiftNames }: Voice,
  items: T[],
  shiftOf: (item: T) => Id,
  about: (item: T) => string,
): T[][] {
  const groups: { about: string; items: T[] }[] = [];
  for (const item of items) {
    const [id, same] = [shiftOf(item), about(item)];
    const fits = (other: Id) =>
      // Two places on one shift are still two places.
      shiftName(other) !== shiftName(id) && shiftNames([other, id]).length === 1;
    const group = groups.find((group) => group.about === same && group.items.map(shiftOf).every(fits));
    if (group) group.items.push(item);
    else groups.push({ about: same, items: [item] });
  }
  return groups.map(({ items }) => items);
}

/** What a repair needs, for anyone who can't see the chart change. */
export const fixWords = ({ score: { peopleChanged, uncovered } }: Repair) =>
  `${count(peopleChanged, "person", "people")} to call. ${
    uncovered > 0 ? `${count(uncovered, "shift")} still open.` : "Every shift covered."
  }`;

const takesTheirs = ({ nameOf, shiftName }: Voice, { shiftId, to }: Change) =>
  `${nameOf(to)} takes their ${shiftName(shiftId)}.`;

/** What to ask one person to do, and who takes the shifts they'd give up. */
export const askFor = (voice: Voice, asked: Change[], all: Change[], staffId: Id, givenUp: GivenUp[] = []) => [
  ...voice.shiftNames(asked.map(({ shiftId }) => shiftId)).map((name) => `Work ${name}.`),
  ...all.filter(({ from }) => from === staffId).map((change) => takesTheirs(voice, change)),
  ...givenUp
    .filter((shift) => shift.staffId === staffId)
    .map(({ shiftId }) => `They come off ${voice.shiftName(shiftId)}, and nobody takes it.`),
];

/** A swap to choose: who covers, and which of their shifts they don't have to work. */
export function swapWords(voice: Voice, repair: Repair) {
  const trades = tradesIn(repair);
  const namesOf = (staffIds: Id[]) => list([...new Set(staffIds)].map(voice.nameOf));
  const askedIds = trades.map(({ cover }) => cover.to);
  const swapping = trades.flatMap(({ cover, back }) => [cover.to, back.to]);
  const others = repair.changes.flatMap(({ to }) => (swapping.includes(to) ? [] : to));
  /** With other shifts to cover too, it says which one is being swapped. */
  const isAll = repair.changes.length + repair.uncoveredShiftIds.length === 2 * trades.length;
  return {
    askedIds,
    name: namesOf(askedIds),
    /** Whoever works a shift in return. */
    returning: trades.map(({ back }) => voice.nameOf(back.to)),
    /** For once it's chosen. */
    title: `${namesOf(swapping)} swap shifts.`,
    lines: [
      ...trades.flatMap(({ cover, back }) => [
        isAll ? [] : `Covers ${voice.shiftName(cover.shiftId)}.`,
        takesTheirs(voice, back),
      ]),
      others.length ? `Also needs ${namesOf(others)}.` : [],
    ].flat(),
  };
}

/** What to check before a repair leaves someone's own shift empty. */
export function giveUpWords({ nameOf, shiftName, shiftNames }: Voice, givenUp: GivenUp[], changes: Change[]) {
  const people = [...new Set(givenUp.map(({ staffId }) => staffId))];
  const names = list(people.map(nameOf));
  return {
    title:
      givenUp.length === 1 ? `Take ${names} off ${shiftName(givenUp[0].shiftId)}?` : `Leave ${count(givenUp.length, "more shift")} empty?`,
    lines: people.map((staffId) => {
      const own = (of: { shiftId: Id }[]) => list(shiftNames(of.map(({ shiftId }) => shiftId)));
      return `To cover ${own(changes.filter(({ to }) => to === staffId))}, ${nameOf(staffId)} comes off ${own(givenUp.filter((shift) => shift.staffId === staffId))}. Nobody can take that, so it would be empty.`;
    }),
  };
}

/** The solver's facts about one person. */
const factsAbout = (reasons: Reason[], staffId: Id) => (code: Reason["code"]) =>
  reasons.flatMap((reason) => (reason.staffId === staffId && reason.code === code ? [reason.values] : []));

/** What covering would cost someone, if it goes past their limits. It's empty if it doesn't. */
export function limitWords({ shiftName, minRestMinutes }: Voice, reasons: Reason[], staffId: Id): string[] {
  const facts = factsAbout(reasons, staffId);
  const rest = Math.min(...facts("REST").map(({ minutes }) => Number(minutes)));
  const over = facts("HOURS")
    .filter(({ minutes, max }) => Number(minutes) > Number(max))
    .sort((a, b) => Number(b.minutes) - Number(a.minutes))
    .slice(0, 1);
  return [
    ...facts("RIGHT_BEFORE").map(({ other }) => `It’s right before their ${shiftName(String(other))}.`),
    ...facts("RIGHT_AFTER").map(({ other }) => `It’s right after their ${shiftName(String(other))}.`),
    ...(rest < minRestMinutes ? [`They’d only have ${hourCount(rest)} between shifts.`] : []),
    ...over.map(
      ({ minutes, max }) => `It’s ${hourCount(Number(minutes) - Number(max))} over their ${inHours(Number(max))} that week.`,
    ),
  ];
}

/** Why this person was picked, in words taken straight from the solver's facts. */
export function whyThem({ has, minRestMinutes }: Voice, reasons: Reason[], staffId: Id): string {
  const facts = factsAbout(reasons, staffId);
  const skills = has([...new Set(facts("SKILL").map(({ skillId }) => String(skillId)))]);
  const rest = facts("REST").map(({ minutes }) => Number(minutes));
  // If it's more than one week, the fullest one matters most.
  const [hours] = facts("HOURS").sort((a, b) => Number(b.minutes) - Number(a.minutes));
  return [
    `${skills[0].toUpperCase()}${skills.slice(1)}.`,
    facts("VOLUNTEERED").length > 0 && "Up for extra shifts.",
    !facts("SWAP").length && "Free then.",
    // `limitWords` says it if it's a problem.
    Math.min(...rest) >= minRestMinutes && rest.length > 0 && `At least ${restWords(Math.min(...rest))} rest either side.`,
    hours && Number(hours.minutes) <= Number(hours.max) && `${inHours(Number(hours.minutes))} of ${inHours(Number(hours.max))} hours that week.`,
  ]
    .filter(Boolean)
    .join(" ");
}

const inTheWay: Record<RuleCode, (voice: Voice, blocker: Blocker) => string> = {
  ABSENT: () => "Out",
  EXCLUDED: () => "Said no",
  GIVEN_UP: () => "Coming off it",
  MISSING_SKILL: ({ lacks }, { skillIds = [] }) => lacks(skillIds),
  UNAVAILABLE: () => "Away then",
  OVERLAP: () => "Already working then",
  REST: ({ minRestMinutes }) => `Would get less than ${restWords(minRestMinutes)} rest`,
  MAX_HOURS: () => "Would go over their hours",
  ALREADY_STARTED: () => "The shift has already started",
};

/** Why nobody can take a shift, with people grouped by what's in the way. */
export function whyNobody(voice: Voice, blockers: Blocker[], shiftId: Id): { why: string; names: string[] }[] {
  const own = blockers.filter((blocker) => blocker.shiftId === shiftId);
  const whyNot = (blocker: Blocker) => inTheWay[blocker.rule](voice, blocker);
  const started = own.find(({ rule }) => rule === "ALREADY_STARTED");
  if (started) return [{ why: whyNot(started), names: [] }];
  return (Object.keys(inTheWay) as RuleCode[]).flatMap((rule) =>
    // People can be missing different skills.
    groupBy(own.filter((blocker) => blocker.rule === rule), whyNot).map((same) => ({
      why: whyNot(same[0]),
      names: same.map(({ staffId }) => voice.nameOf(staffId)),
    })),
  );
}
