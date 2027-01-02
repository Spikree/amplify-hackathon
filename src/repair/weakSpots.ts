import { addDays, dayNames, instantAt } from "@/rota/time";
import { groupBy, list, shiftKey, type RotaShift, type RotaTeam } from "@/rota/week";
import { lastResorts, overlaps } from "@/solver/rules";
import { canTake, heldBy, isWeak, stressCases, type StressCase, type StressRating, type StressResult } from "@/solver/stress";
import type { Id, SolveInput, Staff } from "@/solver/types";
import { solverInput } from "./saved";
import { count, type Voice } from "./words";

/** Finds where a saved week would struggle, by trying what happens if each person was out. Pure logic. */

export type TestWeek = {
  team: RotaTeam;
  week: string;
  /** This week's shifts, and the weeks on either side. */
  shifts: RotaShift[];
  now: number;
  /** How many shifts each person has covered lately, if that's known. */
  covers: Record<Id, number>;
};
/** One person out for one day, and the places they'd leave. */
export type Test = StressCase & { shiftIds: Id[] };
export type TestResult = StressResult & { case: Test };
/** A gap in the rota. Several people can be on one shift, so it can be about any one of them. */
export type WeakSpot = { title: string; rating: StressRating; results: TestResult[] };
/** A skill that would clear some weak spots, if any one of these people had it. */
export type Training = { skillId: Id; staffIds: Id[]; clears: number };

// ---------- The tests ----------

/**
 * The week a test starts from. Anyone who can't work a shift already comes off it first, so a test
 * is only ever about the person it says is out.
 */
export function weekToTest({ shifts, ...rest }: TestWeek): TestWeek {
  const [before, after] = [addDays(rest.week, -7), addDays(rest.week, 7)];
  const away = new Map(rest.team.staff.map(({ id, away }) => [id, away]));
  return {
    ...rest,
    shifts: shifts.flatMap((shift) => {
      if (shift.week < before || shift.week > after) return [];
      const can = !shift.staffId || !away.get(shift.staffId)?.some((range) => overlaps(range, shift));
      return can ? shift : { ...shift, staffId: null };
    }),
  };
}

/** What to ask the solver. Only whoever a test is about is out. */
export const inputFor = ({ team, shifts, covers, now }: TestWeek, test?: StressCase): SolveInput =>
  solverInput({
    team,
    shifts,
    repair: { out: test ? [{ staffId: test.staffId, range: test.absence }] : [], wanted: [], answers: [], covers },
    now,
  });

/** Each person, on each day they still have to work. */
export function testsFor(rota: TestWeek): Test[] {
  const { team, week, shifts, now } = rota;
  const days = dayNames.map((_, day) => {
    const key = addDays(week, day);
    return {
      key,
      start: Math.max(now + 1, instantAt(key, 0, team.zone)),
      end: instantAt(addDays(key, 1), 0, team.zone),
    };
  });
  const own = new Map(groupBy(shifts, ({ staffId }) => staffId ?? "").map((same) => [same[0].staffId, same]));
  return stressCases(inputFor(rota), days).map((item) => ({
    ...item,
    shiftIds: own.get(item.staffId)!.flatMap((shift) => (overlaps(shift, item.absence) ? shift.id : [])),
  }));
}

/** How many places still to come have nobody who can work them. They aren't part of any test. */
export const unfilled = ({ week, shifts, now }: TestWeek) =>
  shifts.filter((shift) => shift.week === week && shift.start > now && !shift.staffId).length;

// ---------- The weak spots ----------

/** Names the gap in the rota, never the person who might be out. */
export function gapTitle({ shiftNames }: Voice, { case: { shiftIds }, rating, repair }: TestResult) {
  const names = shiftNames(rating === "breaks" ? repair.uncoveredShiftIds : shiftIds);
  const one = names.length === 1;
  const what =
    rating === "unknown"
      ? "couldn’t be checked in time"
      : rating === "breaks"
        ? `${one ? "has" : "have"} no backup`
        : `${one ? "takes" : "take"} ${count(repair.score.peopleChanged, "call")} to cover`;
  return `${list(names)}, ${what}`;
}

/** Everyone a weak spot is about. Only one of them has to be out. */
export const ifOut = (names: string[]) =>
  names.length > 4 ? `If any one of ${names.length} people is out` : `If ${list(names, "or")}’s out`;

/** Each gap once, the worst first, and then in the order they'd happen. */
export function weakSpots(results: TestResult[], { shifts }: TestWeek, voice: Voice): WeakSpot[] {
  const startOf = new Map(shifts.map(({ id, start }) => [id, start]));
  const weak = results.filter(isWeak).map((result) => ({
    result,
    title: gapTitle(voice, result),
    name: voice.nameOf(result.case.staffId),
    start: Math.min(...result.case.shiftIds.map((id) => startOf.get(id)!)),
  }));
  weak.sort(
    (a, b) =>
      Number(b.result.rating === "breaks") - Number(a.result.rating === "breaks") ||
      a.start - b.start ||
      a.title.localeCompare(b.title) ||
      a.name.localeCompare(b.name),
  );
  return groupBy(weak, ({ title }) => title).map((same) => ({
    title: same[0].title,
    rating: same[0].result.rating,
    results: same.map(({ result }) => result),
  }));
}

// ---------- Training ----------

/**
 * The skills that would clear the most weak spots, if one more person had them. Nothing needs solving
 * again: a weak spot is cleared when one person can simply take the shifts, and only the skills
 * those shifts need can change that.
 */
export function trainingFor(rota: TestWeek, spots: WeakSpot[]): Training[] {
  const clears = new Map<string, number>();
  for (const { results } of spots) {
    const [first, ...others] = results.map((result) => wouldClear(rota, result));
    for (const option of first)
      if (others.every((other) => other.has(option))) clears.set(option, (clears.get(option) ?? 0) + 1);
  }
  return rota.team.skills
    .flatMap(({ id: skillId }): Training[] => {
      const found = rota.team.staff.map(({ id }) => ({ id, clears: clears.get(`${skillId} ${id}`) ?? 0 }));
      const most = Math.max(...found.map(({ clears }) => clears));
      return most ? [{ skillId, clears: most, staffIds: found.flatMap(({ id, clears }) => (clears === most ? id : [])) }] : [];
    })
    .sort((a, b) => b.clears - a.clears);
}

/** Every new skill for one person that would mean one call fixes it. */
function wouldClear(rota: TestWeek, result: TestResult) {
  const { case: test } = result;
  const places = rota.shifts.filter(({ id }) => test.shiftIds.includes(id));
  const needed = [...new Set(places.flatMap(({ skillIds }) => skillIds))];
  /**
   * Everyone on the same shifts, if those need several skills. If one of them learns a skill, whoever
   * takes the empty place might not need it.
   */
  const shared = new Set(places.flatMap((place) => (place.skillIds.length > 1 ? shiftKey(place) : [])));
  const beside = new Set(
    rota.shifts.flatMap((shift) => (shift.staffId && shared.size && shared.has(shiftKey(shift)) ? shift.staffId : [])),
  );

  const input = inputFor(rota, test);
  const isEnough = onePerson(input, result);
  const options = new Set<string>();
  for (const person of input.staff)
    for (const skillId of needed) {
      if (person.id === test.staffId || person.skillIds.includes(skillId)) continue;
      const learn = <T extends { id: Id; skillIds: Id[] }>(other: T): T =>
        other.id === person.id ? { ...other, skillIds: [...other.skillIds, skillId] } : other;
      if (beside.has(person.id)) {
        const asked = inputFor({ ...rota, team: { ...rota.team, staff: rota.team.staff.map(learn) } }, test);
        if (asked.staff.some(onePerson(asked, result))) options.add(`${skillId} ${person.id}`);
      } else if (isEnough(learn(person))) options.add(`${skillId} ${person.id}`);
    }
  return options;
}

/** Whether someone could take everything in a test, and is who the solver would go for. */
function onePerson(input: SolveInput, { case: test, repair }: TestResult) {
  const open = input.shifts.filter(({ id }) => test.shiftIds.includes(id));
  const held = heldBy(input);
  const resorts = lastResorts(input);
  return (person: Staff) =>
    (repair.uncoveredShiftIds.length > 0 || !resorts.has(person.id) || open.length <= repair.score.lastResorts) &&
    canTake(person, open, held, input);
}
