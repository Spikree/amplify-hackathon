import { addDays, dayNames, dayWords, hoursWords, rangeWords } from "@/rota/time";
import { groupBy, list, skillNames, type PlacedShift, type RotaTeam } from "@/rota/week";
import type { Change, Id } from "@/solver/types";
import type { Absence, Answer, OpenRepair, PastRepair, Reply, Step, Wanted } from "./saved";
import { count, duration, type Voice } from "./words";

/** What to say about a real team, whose skills could be anything. Pure logic. */

const LEFT = "Someone who has left";
const GONE = "a shift that has gone";
export const namesOf = (staff: { id: Id; name: string }[]) => {
  const names = new Map(staff.map(({ id, name }) => [id, name]));
  return (staffId: Id | null) => (staffId && names.get(staffId)) || LEFT;
};

/** `shifts` are placed around the week on show. Any in another week get a date. */
export function teamVoice(team: RotaTeam, week: string, shifts: PlacedShift[]): Voice {
  const byId = new Map(shifts.map((shift) => [shift.id, shift]));
  const shiftNames = (shiftIds: Id[]) =>
    groupBy(
      shiftIds.flatMap((id) => byId.get(id) ?? []),
      ({ skillIds, from, to }) => `${skillIds} ${from} ${to}`,
    ).map((same) => {
      const [{ skillIds, from, to }] = same;
      const days = same.map(({ day }) => dayNames[day] ?? dayWords(addDays(week, day)));
      return `${skillNames(team, skillIds)} on ${list(days)}, ${hoursWords(from, to)}`;
    });
  return {
    nameOf: namesOf(team.staff),
    shiftNames,
    shiftName: (shiftId) => shiftNames([shiftId])[0] ?? GONE,
    has: (skillIds) => `has ${skillNames(team, skillIds)}`,
    lacks: (skillIds) => `Doesn’t have ${skillNames(team, skillIds, "or")}`,
    minRestMinutes: team.minRestMinutes,
  };
}

/** "Ben works Till on Monday and Tuesday, 9am to 5pm, instead of Ana." These differ only in their shift. */
export function changeWords({ nameOf, shiftNames }: Voice, same: Change[]) {
  const [{ from, to }] = same;
  const shifts = list(shiftNames(same.map(({ shiftId }) => shiftId))) || GONE;
  return `${nameOf(to)} works ${shifts}${from ? `, instead of ${nameOf(from)}` : ""}.`;
}

/** "Ana can’t come in on Monday 4 January, 9am to 5pm." */
function outWords(out: Absence[], nameOf: Voice["nameOf"], zone: string) {
  const names = [...new Set(out.map(({ staffId }) => nameOf(staffId)))];
  const when = new Set(out.map(({ range }) => rangeWords(range, zone, true)));
  const who = names.length > 3 ? count(names.length, "person", "people") : list(names);
  return `${who} can’t come in${when.size === 1 ? ` ${[...when][0]}` : ""}.`;
}

/** "Till needs someone on Monday 4 January, 9am to 5pm." */
function emptyWords(wanted: Wanted[], skills: RotaTeam["skills"], zone: string) {
  const same = groupBy(wanted, ({ skillIds, range }) => `${skillIds} ${range.start} ${range.end}`);
  if (same.length > 1) return `${count(wanted.length, "empty shift")} need someone.`;
  const [{ skillIds, range }] = wanted;
  const who = wanted.length > 1 ? count(wanted.length, "person", "people") : "someone";
  return `${skillNames({ skills }, skillIds)} need${skillIds.length > 1 ? "" : "s"} ${who} ${rangeWords(range, zone, true)}.`;
}

/** Why cover is needed: who is out, and any empty shifts. */
export const needWords = (
  { out, wanted }: Pick<OpenRepair, "out" | "wanted">,
  nameOf: Voice["nameOf"],
  skills: RotaTeam["skills"],
  zone: string,
) =>
  [out.length ? outWords(out, nameOf, zone) : [], wanted.length ? emptyWords(wanted, skills, zone) : []]
    .flat()
    .join(" ");

export const replyWords: Record<Reply, string> = {
  yes: "said yes",
  no: "said no",
  no_answer: "didn’t answer",
};

/** Each answer so far, in the order they came. Someone can have given more than one kind. */
export const answersSoFar = (answers: Answer[]) => [
  ...new Map(
    answers.map(({ staffId, reply }) => [`${staffId} ${reply}`, { staffId, reply }]),
  ).values(),
];

/** What it was about, for the history: "Ana and 1 empty shift". */
export function aboutWords({ out, steps }: PastRepair, nameOf: (id: Id | null) => string) {
  const empty = new Set(steps.flatMap(({ kind, shiftIds }) => (kind === "wanted" ? shiftIds : []))).size;
  return list([...new Set(out.map(({ staffId }) => nameOf(staffId))), empty ? count(empty, "empty shift") : []].flat());
}

/** One line of what happened, for the history. */
export function stepWords({ kind, staffId, shiftIds }: Step, { steps }: PastRepair, nameOf: (id: Id | null) => string) {
  const name = nameOf(staffId);
  const shifts = count(shiftIds.length, "shift");
  switch (kind) {
    case "out":
      return `${name} was marked as out`;
    case "back":
      return `${name} could come in after all${shiftIds.length ? `, and went back on ${shifts}` : ""}`;
    case "left_team":
      return "Someone who was out was removed from the team";
    case "wanted":
      return `${count(shiftIds.length, "empty shift")} needed someone`;
    case "not_wanted":
      return `Stopped looking for someone for ${shifts}`;
    case "yes":
    case "no":
    case "no_answer":
      return `${name} ${replyWords[kind]}${kind === "yes" ? ` to ${shifts}` : ""}`;
    case "answer_cleared":
      return `An answer from ${name} was undone`;
    case "started_again":
      return "Started again without the earlier yeses";
    case "repair_applied":
      return steps.some((step) => step.kind === "cover_applied" || step.kind === "left_empty")
        ? "The rota was changed"
        : "Marked as sorted";
    case "cover_applied":
      return `${name} took ${shifts}`;
    case "left_empty":
      return `${shifts} left empty`;
  }
}

/** How it ended: "Covered in 12 minutes", or what was left. */
export function resultWords({ openedAt, coveredAt, steps }: PastRepair) {
  if (coveredAt !== null) {
    const took = coveredAt - openedAt;
    const minute = 60_000;
    return `Covered in ${duration(took < minute ? took : Math.round(took / minute) * minute)}`;
  }
  const during = (wanted: Step["kind"]) => steps.flatMap(({ kind, shiftIds }) => (kind === wanted ? shiftIds : []));
  const left = during("left_empty");
  const back = during("back");
  const empty = left.filter((id) => !back.includes(id)).length;
  return empty ? `${count(empty, "shift")} left empty` : left.length ? "Came in after all" : "Called off";
}
