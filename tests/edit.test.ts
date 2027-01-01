import { describe, expect, it } from "vitest";
import {
  applyChanges,
  copyDay,
  fitRank,
  fitsFor,
  issuesWith,
  minutesByPerson,
  planFor,
  planNew,
  removeAll,
  shiftWith,
  skillChoices,
  slotAt,
  undoOf,
  writeShift,
  type Change,
  type Held,
  type Place,
  type Spot,
  type Week,
} from "@/rota/edit";
import type { RotaPerson, RotaTeam } from "@/rota/week";

const WEEK = "2027-01-04";
const H = 60;

const person = (id: string, skillIds: string[], over: Partial<RotaPerson> = {}): RotaPerson => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  skillIds,
  maxWeekMinutes: 40 * H,
  away: [],
  canAsk: true,
  ...over,
});
const team = (over: Partial<RotaTeam> = {}): RotaTeam => ({
  zone: "Europe/London",
  minRestMinutes: 11 * H,
  skills: [{ id: "till", name: "Till" }, { id: "keys", name: "Keys" }],
  staff: [person("ana", ["till", "keys"]), person("ben", ["till"]), person("cal", ["till"]), person("dee", [])],
  hours: [],
  ...over,
});
/** Open 9am to 9pm from Monday to Friday. */
const hours = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opens: "09:00:00", closes: "21:00:00" }));

type Short = [id: string, staffId: string | null, day: number, from: number, to: number, skillId?: string];
/** A week from short notes, in hours. */
const weekOf = (places: Short[], over: Partial<RotaTeam> = {}): Week => {
  const empty = { week: WEEK, team: team(over), shifts: [] };
  const added = places.map(([id, staffId, day, from, to, skillId = "till"]) => ({
    before: null,
    after: { id, staffId, skillIds: [skillId], day, from: from * H, to: to * H },
  }));
  return { ...empty, shifts: applyChanges(empty, added) };
};
/** The other way round, with new places called "new". */
const notes = ({ week, shifts }: Week): Short[] =>
  shifts
    .filter((shift) => shift.week === week)
    .map(({ id, staffId, day, from, to, skillIds: [skillId] }): Short => {
      const name = id.length > 20 ? "new" : id;
      return skillId === "till" ? [name, staffId, day, from / H, to / H] : [name, staffId, day, from / H, to / H, skillId];
    })
    .sort((a, b) => a[2] - b[2] || a[3] - b[3] || a[0].localeCompare(b[0]));
const after = (now: Week, changes: Change[] = []) => notes({ ...now, shifts: applyChanges(now, changes) });
const place = (now: Week, id: string) => shiftWith(now, id).find((one) => one.id === id) as Place;

const drag = (staffId: string, from?: Place): Held => ({ kind: "person", staffId, from });
const onto = (placeId: string): Spot => ({ on: "shift", placeId });
const at = (day: number, hour: number): Spot => ({ on: "time", day, at: hour * H });

it("treats the same skills in any order as one shift", () => {
  const form = { days: [0], from: 9 * H, to: 17 * H, empty: 0 };
  const both = writeShift({ ...form, skillIds: ["till", "keys"], staffIds: ["ana"] });
  const more = writeShift({ ...form, skillIds: ["keys", "till", "till"], staffIds: ["ben"] });
  const shifts = applyChanges({ week: WEEK, team: team(), shifts: [] }, [...both, ...more]);
  const now = { week: WEEK, team: team(), shifts };
  expect(shiftWith(now, shifts[0].id)).toHaveLength(2);
  // Ben only knows the till, and that's enough to join in.
  expect(issuesWith(now, more)).toEqual([]);
  // One skill fewer makes it a different shift.
  const places = shiftWith(now, shifts[0].id);
  expect(writeShift({ ...form, places, skillIds: ["keys", "till"], staffIds: ["ana", "ben"] })).toEqual([]);
  expect(writeShift({ ...form, places, skillIds: ["till"], staffIds: ["ana", "ben"] })).toHaveLength(2);
});

describe("changes", () => {
  it("can be undone, and made twice without doing any more", () => {
    const now = weekOf([["a", "ana", 0, 9, 17], ["b", null, 0, 9, 17]]);
    const [a, b] = shiftWith(now, "a");
    const changes: Change[] = [
      { before: a, after: { ...a, day: 3, staffId: "ben" } },
      { before: b, after: null },
      { before: null, after: { ...a, id: "c", from: 18 * H, to: 20 * H } },
    ];
    const once = applyChanges(now, changes);
    expect(notes({ ...now, shifts: once })).toEqual([["c", "ana", 0, 18, 20], ["a", "ben", 3, 9, 17]]);
    expect(applyChanges({ ...now, shifts: once }, changes)).toEqual(once);
    expect(after({ ...now, shifts: once }, undoOf(changes))).toEqual(notes(now));
  });

  it("keeps clock times on the night the clocks change", () => {
    const [night] = applyChanges({ week: "2027-03-22", team: team(), shifts: [] }, [
      { before: null, after: { id: "n", staffId: null, skillIds: ["till"], day: 5, from: 22 * H, to: 30 * H } },
    ]);
    expect((night.end - night.start) / 3_600_000).toBe(7);
  });
});

describe("the form", () => {
  const now = weekOf([["a", "ana", 0, 9, 17], ["b", "ben", 0, 9, 17], ["c", null, 0, 9, 17]]);
  const form = { places: shiftWith(now, "a"), days: [0], skillIds: ["till"], from: 9 * H, to: 17 * H, staffIds: ["ana", "ben"], empty: 1 };

  it("saves nothing when nothing changed", () => {
    expect(writeShift(form)).toEqual([]);
  });

  it("keeps the place of whoever stays, and uses up the others first", () => {
    expect(after(now, writeShift({ ...form, staffIds: ["cal", "ben"], empty: 0, day: 1 } as typeof form))).toEqual([
      ["a", "cal", 0, 9, 17],
      ["b", "ben", 0, 9, 17],
    ]);
    const more = after(now, writeShift({ ...form, days: [2], skillIds: ["keys"], staffIds: ["ana", "ben", "cal"], empty: 1 }));
    expect(more.map(([id, who]) => [id, who])).toEqual([["a", "ana"], ["b", "ben"], ["c", "cal"], ["new", null]]);
    expect(more.every(([, , day, , , skill]) => day === 2 && skill === "keys")).toBe(true);
  });

  it("adds a new shift on each day", () => {
    const changes = writeShift({ ...form, places: undefined, days: [1, 4], staffIds: ["ana"], empty: 1 });
    expect(after(weekOf([]), changes).map(([, who, day]) => [who, day])).toEqual([["ana", 1], [null, 1], ["ana", 4], [null, 4]]);
  });

  it("fills the empty places that are already there at those times", () => {
    const gaps = weekOf([["a", null, 1, 9, 17, "keys"], ["b", null, 1, 9, 17], ["c", null, 1, 10, 17], ["d", "cal", 4, 9, 17]]);
    const spare = gaps.shifts.filter(({ staffId }) => !staffId);
    const add = { days: [1, 4], skillIds: ["till"], from: 9 * H, to: 17 * H, staffIds: ["ana"], empty: 0, spare };
    // A till shift doesn't stop keys being needed, and other times are another shift.
    expect(after(gaps, writeShift(add))).toEqual([
      ["a", null, 1, 9, 17, "keys"],
      ["b", "ana", 1, 9, 17],
      ["c", null, 1, 10, 17],
      ["d", "cal", 4, 9, 17],
      ["new", "ana", 4, 9, 17],
    ]);
    // One for both skills does what either empty place was for.
    const both = writeShift({ ...add, days: [1], skillIds: ["till", "keys"], staffIds: ["ana", "ben", "cal"] });
    expect(both.map(({ before, after }) => [before?.id, after?.staffId, after?.skillIds])).toEqual([
      ["a", "ana", ["keys", "till"]],
      ["b", "ben", ["keys", "till"]],
      [undefined, "cal", ["keys", "till"]],
    ]);
    // Adding an empty place is still one more.
    expect(after(gaps, writeShift({ ...add, days: [1], staffIds: [], empty: 1 }))).toHaveLength(5);
  });
});

describe("dragging a name", () => {
  const now = weekOf([["a", "ana", 0, 9, 17], ["b", null, 0, 9, 17], ["c", "ben", 1, 9, 17]]);

  it("fills an empty place first, or makes room for one more", () => {
    expect(after(now, planFor(now, drag("cal"), onto("a"))!.changes)).toContainEqual(["b", "cal", 0, 9, 17]);
    const plan = planFor(now, drag("cal"), onto("c"))!;
    expect(plan).toMatchObject({ where: "c", words: "Till on Tuesday, 9am to 5pm", warnings: [], refusal: undefined });
    expect(after(now, plan.changes)).toContainEqual(["new", "cal", 1, 9, 17]);
    expect(after(now, plan.changes)).toHaveLength(4);
  });

  it("does nothing on a shift they're on, but a tap takes them off", () => {
    expect(planFor(now, drag("ana"), onto("b"))).toBeNull();
    const off = planFor(now, drag("ana"), onto("b"), { tapping: true })!;
    expect(off.words).toBe("Take Ana off");
    expect(after(now, off.changes)).toContainEqual(["a", null, 0, 9, 17]);
    // A place that was only made for them goes too.
    expect(after(now, planFor(now, drag("ana"), onto("b"), { tapping: true, isExtra: (id) => id === "a" })!.changes)).toHaveLength(2);
  });

  it("moves someone from one shift to another, or copies them", () => {
    const ana = drag("ana", place(now, "a"));
    expect(after(now, planFor(now, ana, onto("c"))!.changes)).toEqual([["a", null, 0, 9, 17], ["b", null, 0, 9, 17], ["c", "ben", 1, 9, 17], ["new", "ana", 1, 9, 17]]);
    expect(after(now, planFor(now, ana, onto("c"), { copy: true })!.changes)).toContainEqual(["a", "ana", 0, 9, 17]);
    expect(after(now, planFor(now, ana, { on: "team" })!.changes)).toContainEqual(["a", null, 0, 9, 17]);
    expect(planFor(now, drag("ana"), { on: "team" })).toBeNull();
  });

  it("makes a shift on an empty time, and asks which skill if it could be several", () => {
    const ben = planFor(now, drag("ben"), at(3, 10.2))!;
    expect(ben).toMatchObject({ where: { day: 3, from: 10 * H, to: 18 * H }, words: "New shift on Thursday, 10am to 6pm" });
    expect(after(now, ben.changes)).toContainEqual(["new", "ben", 3, 10, 18]);
    expect(planFor(now, drag("ana"), at(3, 10))).toMatchObject({ changes: undefined, warnings: [] });
    expect(after(now, planFor(now, drag("ana"), at(3, 10), { skillIds: ["keys"] })!.changes)).toContainEqual(["new", "ana", 3, 10, 18, "keys"]);
    // A name from a Till shift is still for Till.
    expect(after(now, planFor(now, drag("ana", place(now, "a")), at(3, 10))!.changes)).toContainEqual(["new", "ana", 3, 10, 18]);
    // Nobody can be missing a skill before one is chosen.
    expect(skillChoices(now.team, "dee")).toHaveLength(2);
    expect(planFor(now, drag("dee"), at(3, 10))!.warnings).toEqual([]);
    expect(planFor(now, drag("dee"), at(3, 10), { skillIds: ["till"] })!.warnings).toEqual(["Doesn’t have Till"]);
  });

  it("fills an empty place at that time, if they can do it", () => {
    const gap = weekOf([["a", "ben", 3, 9, 17], ["b", null, 6, 9, 17, "keys"]]);
    const filled = [["a", "ben", 3, 9, 17], ["b", "ana", 6, 9, 17, "keys"]];
    // The skills that were picked last don't make it another shift.
    const ana = planFor(gap, drag("ana"), at(6, 10), { skillIds: ["till"] })!;
    expect(ana).toMatchObject({ where: "b", words: "Keys on Sunday, 9am to 5pm" });
    expect(ana.done).toBe("Ana is on Keys on Sunday, 9am to 5pm.");
    expect(after(gap, ana.changes)).toEqual(filled);
    // There's nothing to ask, because the place already has its skills.
    expect(after(gap, planFor(gap, drag("ana"), at(6, 10))!.changes)).toEqual(filled);
    // Drawing the same times fills it too. Other times are another shift.
    const draw = (from: number) =>
      after(gap, planFor(gap, { kind: "draw", day: 6, at: from * H, staffId: "ana" }, at(6, 17), { skillIds: ["keys"] })!.changes);
    expect(draw(9)).toEqual(filled);
    expect(draw(12)).toHaveLength(3);
    // Ben doesn't have keys, so the empty place still needs someone who does.
    expect(after(gap, planFor(gap, drag("ben"), at(6, 10))!.changes)).toHaveLength(3);
    // So does a second place for nobody yet.
    expect(after(gap, planNew(gap, { day: 6, from: 9 * H, to: 17 * H }, { skillIds: ["keys"] }).changes)).toHaveLength(3);
    // They can't fill a place on a shift they're on already.
    const both = weekOf([["a", "ana", 6, 9, 17], ["b", null, 6, 9, 17]]);
    expect(planFor(both, drag("ana"), at(6, 10))!.refusal).toBe("Ana is already working at that time on Sunday.");
    // Coming from another shift works the same way.
    const swap = weekOf([["a", "ana", 3, 9, 17], ["b", null, 6, 9, 17, "keys"]]);
    expect(after(swap, planFor(swap, drag("ana", place(swap, "a")), at(6, 10))!.changes)).toEqual([
      ["a", null, 3, 9, 17],
      ["b", "ana", 6, 9, 17, "keys"],
    ]);
  });

  it("refuses to book someone twice, and only warns about the rest", () => {
    const busy = weekOf(
      [["a", "ben", 0, 13, 22], ["b", null, 0, 9, 14], ["c", null, 1, 7, 15, "keys"], ["d", null, 3, 9, 17]],
      { staff: [person("ben", ["till"], { maxWeekMinutes: 15 * H, away: [{ start: Date.UTC(2027, 0, 7), end: Date.UTC(2027, 0, 8) }] })] },
    );
    expect(planFor(busy, drag("ben"), onto("b"))!.refusal).toBe("Ben is already working at that time on Monday.");
    expect(planFor(busy, drag("ben"), onto("c"))).toMatchObject({
      refusal: undefined,
      warnings: ["Doesn’t have Keys", "Only 9 hours’ rest", "17 of 15 hours"],
    });
    expect(planFor(busy, drag("ben"), onto("d"))!.warnings).toEqual(["Away then", "17 of 15 hours"]);
    // Their old shift doesn't count when they're leaving it.
    expect(planFor(busy, drag("ben", place(busy, "a")), onto("b"))).toMatchObject({ refusal: undefined, warnings: [] });
    expect([...fitsFor(busy, "ben")]).toEqual([["a", "on"], ["b", "busy"], ["c", "warned"], ["d", "warned"]]);
    expect(fitsFor(busy, "ben", "a").get("b")).toBe("free");
  });

  it("doesn't warn again about what was already wrong", () => {
    const over = weekOf([["a", "ben", 0, 9, 17], ["b", null, 2, 9, 17]], { staff: [person("ben", ["till"], { maxWeekMinutes: 4 * H })] });
    expect(planFor(over, drag("ben", place(over, "a")), onto("b"))!.warnings).toEqual([]);
    expect(planFor(over, drag("ben"), onto("b"))!.warnings).toEqual(["16 of 4 hours"]);
  });
});

describe("new shifts", () => {
  it("fill a short gap, stop at closing time, and are as long as shifts usually are", () => {
    const now = weekOf([["a", "ana", 0, 9, 15], ["b", "ben", 0, 17, 21], ["c", "cal", 1, 9, 15]], { hours });
    expect(slotAt(now, 0, 16 * H)).toEqual({ day: 0, from: 15 * H, to: 17 * H });
    expect(slotAt(now, 2, 9.7 * H)).toEqual({ day: 2, from: 9.5 * H, to: 15.5 * H });
    expect(slotAt(now, 2, 17 * H)).toEqual({ day: 2, from: 17 * H, to: 21 * H });
    expect(slotAt(now, 2, 20.9 * H)).toEqual({ day: 2, from: 20 * H, to: 21 * H });
    // Before opening, after closing and on closed days are all allowed.
    expect(slotAt(now, 2, 7 * H)).toEqual({ day: 2, from: 7 * H, to: 13 * H });
    expect(slotAt(now, 6, 21 * H)).toEqual({ day: 6, from: 21 * H, to: 27 * H });
    expect(slotAt(weekOf([]), 2, 9 * H)).toEqual({ day: 2, from: 9 * H, to: 17 * H });
  });

  it("start on the next day after midnight", () => {
    const bar = weekOf([["a", "ana", 4, 18, 25], ["b", "ben", 6, 18, 25]], {
      hours: [5, 7].map((weekday) => ({ weekday, opens: "18:00:00", closes: "02:00:00" })),
    });
    expect(slotAt(bar, 4, 25.5 * H)).toEqual({ day: 5, from: H, to: 2 * H });
    // Next Monday isn't in this week.
    expect(slotAt(bar, 6, 25.5 * H)).toEqual({ day: 6, from: 23.5 * H, to: 26 * H });
  });

  it("are for nobody yet, unless someone is chosen", () => {
    const now = weekOf([]);
    const slot = { day: 0, from: 9 * H, to: 17 * H };
    expect(after(now, planNew(now, slot, { skillIds: ["keys"] }).changes)).toEqual([["new", null, 0, 9, 17, "keys"]]);
    expect(planNew(now, slot).changes).toBeUndefined();
  });

  it("can be drawn in either direction", () => {
    const now = weekOf([]);
    const draw = (from: number, to: number, staffId?: string) => planFor(now, { kind: "draw", day: 2, at: from * H, staffId }, at(2, to));
    expect(draw(9.1, 13.3)!.where).toEqual({ day: 2, from: 9 * H, to: 13.5 * H });
    expect(draw(13, 9)!.where).toEqual({ day: 2, from: 9 * H, to: 13 * H });
    expect(draw(9, 9.1)).toBeNull();
    expect(after(now, draw(9, 12, "ben")!.changes)).toEqual([["new", "ben", 2, 9, 12]]);
  });
});

describe("dragging a shift", () => {
  const now = weekOf([["a", "ana", 0, 9, 17], ["b", "ben", 0, 9, 17], ["c", "ben", 2, 12, 20]]);
  const held: Held = { kind: "shift", places: shiftWith(now, "a"), grip: 2 * H };
  const end = (end: "from" | "to"): Held => ({ kind: "end", places: shiftWith(now, "a"), end });

  it("moves everyone on it, in quarters of an hour", () => {
    const plan = planFor(now, held, at(1, 13.1))!;
    expect(plan.words).toBe("Tuesday, 11am to 7pm");
    expect(after(now, plan.changes)).toEqual([["a", "ana", 1, 11, 19], ["b", "ben", 1, 11, 19], ["c", "ben", 2, 12, 20]]);
    expect(planFor(now, held, at(0, 11.05))).toBeNull();
    // It starts on the day it's dropped on.
    expect(planFor(now, held, at(1, 0.5))!.where).toEqual({ day: 1, from: 0, to: 8 * H });
    expect(planFor(now, held, at(1, 27))!.where).toEqual({ day: 1, from: 23.75 * H, to: 31.75 * H });
  });

  it("says who can't make it, by name", () => {
    expect(planFor(now, held, at(2, 13))!.refusal).toBe("Ben is already working at that time on Wednesday.");
    expect(planFor(now, held, at(1, 20))!.warnings).toEqual(["Ben: only 10 hours’ rest"]);
  });

  it("copies it, and leaves off whoever can't work then", () => {
    const plan = planFor(now, held, at(2, 13), { copy: true })!;
    expect(plan).toMatchObject({ refusal: undefined, words: "Copy to Wednesday, 11am to 7pm" });
    expect(after(now, plan.changes)).toEqual(expect.arrayContaining([
      ["a", "ana", 0, 9, 17], ["new", "ana", 2, 11, 19], ["new", null, 2, 11, 19],
    ]));
  });

  it("comes off the rota when it's dropped on the team", () => {
    expect(after(now, planFor(now, held, { on: "team" })!.changes)).toEqual([["c", "ben", 2, 12, 20]]);
    expect(planFor(now, end("to"), { on: "team" })).toBeNull();
  });

  it("changes one end at a time, and never turns inside out", () => {
    expect(planFor(now, end("to"), at(0, 18.4))).toMatchObject({ where: { day: 0, from: 9 * H, to: 18.5 * H }, words: "9am to 6:30pm, 9.5 hours" });
    expect(planFor(now, end("from"), at(0, 7))!.where).toEqual({ day: 0, from: 7 * H, to: 17 * H });
    expect(planFor(now, end("to"), at(0, 3))!.where).toEqual({ day: 0, from: 9 * H, to: 9.25 * H });
    expect(planFor(now, end("from"), at(0, 23))!.where).toEqual({ day: 0, from: 16.75 * H, to: 17 * H });
    // Picking it up half an hour past the end doesn't move the end by itself.
    const late: Held = { kind: "end", places: shiftWith(now, "a"), end: "to", grip: 0.5 * H };
    expect(planFor(now, late, at(0, 17.5))).toBeNull();
    expect(planFor(now, late, at(0, 19.5))!.where).toEqual({ day: 0, from: 9 * H, to: 19 * H });
    const night = weekOf([["n", null, 0, 22, 30]]);
    expect(planFor(night, { kind: "end", places: shiftWith(night, "n"), end: "from" }, at(0, 28))!.where).toEqual({ day: 0, from: 23.75 * H, to: 30 * H });
  });
});

describe("copying a day", () => {
  it("adds what's missing, and leaves off whoever can't work", () => {
    const now = weekOf(
      [
        ["a", "ana", 0, 9, 17],
        ["b", "ben", 0, 9, 17],
        ["c", null, 0, 17, 21, "keys"],
        // Tuesday has one of these places already, and Ben is busy.
        ["d", "cal", 1, 9, 17],
        ["e", "ben", 1, 8, 10, "keys"],
      ],
      { staff: [person("ana", ["till"], { away: [{ start: Date.UTC(2027, 0, 6), end: Date.UTC(2027, 0, 7) }] }), person("ben", ["till"]), person("cal", ["till"])] },
    );
    const changes = copyDay(now, 0, [1, 2]);
    const copied = after(now, changes);
    expect(copied.filter(([, , day]) => day === 1)).toEqual([
      ["e", "ben", 1, 8, 10, "keys"],
      ["d", "cal", 1, 9, 17],
      ["new", "ana", 1, 9, 17],
      ["new", null, 1, 17, 21, "keys"],
    ]);
    expect(copied.filter(([, , day]) => day === 2)).toEqual([
      ["new", "ben", 2, 9, 17],
      ["new", null, 2, 9, 17],
      ["new", null, 2, 17, 21, "keys"],
    ]);
    const next = { ...now, shifts: applyChanges(now, changes) };
    expect(copyDay(next, 0, [1])).toEqual([]);
  });

  it("puts people in places that were empty", () => {
    const now = weekOf([["a", "ana", 0, 9, 17], ["b", null, 1, 9, 17]]);
    expect(after(now, copyDay(now, 0, [1]))).toContainEqual(["b", "ana", 1, 9, 17]);
  });
});

it("counts everyone's hours, and puts whoever suits a shift best first", () => {
  const now = weekOf([["a", "ana", 0, 9, 17], ["b", "ana", 2, 9, 13], ["c", null, 0, 9, 17]]);
  expect([...minutesByPerson(now)]).toEqual([["ana", 12 * H]]);
  const rank = (staffId: string) =>
    fitRank(issuesWith(now, [...removeAll([place(now, "c")]), { before: null, after: { ...place(now, "c"), id: "x", staffId, skillIds: ["keys"], day: 2 } }]));
  expect(["ana", "ben", "cal", "dee"].map(rank)).toEqual([0, 2, 2, 2]);
});
