import { describe, expect, it } from "vitest";
import { teamVoice } from "@/repair/team";
import { ifOut, inputFor, testsFor, trainingFor, unfilled, weakSpots, weekToTest, type TestWeek } from "@/repair/weakSpots";
import { placeShifts, type RotaPerson, type RotaShift } from "@/rota/week";
import { solve } from "@/solver/solve";
import { rate, resultOf, solveCase } from "@/solver/stress";
import type { Id } from "@/solver/types";
import { at, noClock, random, range } from "./helpers";

const week = "2027-01-04";
const skills = [
  { id: "keys", name: "Keys" },
  { id: "till", name: "Till" },
  { id: "floor", name: "Floor" },
];
const person = (id: Id, over: Partial<RotaPerson> = {}): RotaPerson => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  skillIds: ["till"],
  maxWeekMinutes: 2400,
  away: [],
  canAsk: true,
  ...over,
});
/** Monday is 0. */
const on = (day: number, id: Id, staffId: Id | null, skillIds = ["till"], [from, to]: number[] = [9, 17]): RotaShift => ({
  ...{ id, week, skillIds, staffId },
  ...range(24 * day + from, 24 * day + to),
});
/** The day before the week starts, unless it says otherwise. */
const rota = (staff: RotaPerson[], shifts: RotaShift[], now = at(-12)): TestWeek =>
  weekToTest({ team: { zone: "Europe/London", minRestMinutes: 660, skills, staff, hours: [] }, week, shifts, now, covers: {} });

const run = (tested: TestWeek) =>
  testsFor(tested).map((test) => resultOf(test, tested.shifts, solveCase(inputFor(tested, test), noClock)));
const ratings = (tested: TestWeek) => run(tested).map(({ case: { staffId, shiftIds }, rating }) => `${staffId} ${shiftIds} ${rating}`);
const spotsIn = (tested: TestWeek) =>
  weakSpots(run(tested), tested, teamVoice(tested.team, week, placeShifts(tested.shifts, week, "Europe/London")));
const listed = (tested: TestWeek) =>
  spotsIn(tested).map(({ title, results }) => `${title}: ${results.map(({ case: { staffId } }) => staffId)}`);

describe("testing a saved week", () => {
  it("tries each person on each day they work, and says what would happen", () => {
    const staff = [person("ana", { skillIds: ["keys", "till"] }), person("ben")];
    expect(ratings(rota(staff, [on(0, "mon", "ana"), on(1, "tue", "ana", ["keys"]), on(2, "empty", null)]))).toEqual([
      "ana mon safe",
      "ana tue breaks",
    ]);
  });

  it("only tries what's still to come", () => {
    const staff = [person("ana"), person("ben"), person("cal")];
    const shifts = [on(0, "over", "ana"), on(1, "started", "ben"), on(1, "later", "ana", ["till"], [18, 22]), on(2, "wed", "ben")];
    expect(ratings(rota(staff, shifts, at(24 + 12)))).toEqual(["ana later safe", "ben wed safe"]);
    // A night shift that's under way is no longer a test, and the next one still is.
    const nights = [on(0, "last night", "ana", ["till"], [22, 30]), on(1, "tonight", "ana", ["till"], [22, 30])];
    expect(ratings(rota(staff, nights, at(24 + 1)))).toEqual(["ana tonight safe"]);
  });

  it("leaves out the weeks on either side, but keeps to the rest between them", () => {
    const night = { ...on(-1, "sun", "ben", ["till"], [22, 30]), week: "2026-12-28" };
    const rotaWith = (before: RotaShift[]) => rota([person("ana"), person("ben")], [...before, on(0, "mon", "ana")]);
    expect(ratings(rotaWith([]))).toEqual(["ana mon safe"]);
    expect(ratings(rotaWith([night]))).toEqual(["ana mon breaks"]);
    // Nothing further away matters.
    expect(rotaWith([{ ...night, id: "old", week: "2026-12-14" }]).shifts.map(({ id }) => id)).toEqual(["mon"]);
  });

  it("takes whoever is out already off their shifts, so nobody else is blamed for it", () => {
    const both = ["keys", "till"];
    const away = [range(0, 24)];
    const shifts = [on(0, "one", "ana", both), on(0, "two", "ben", both), on(1, "tue", "ana"), on(2, "past", null)];
    const out = rota([person("ana", { skillIds: both, away }), person("ben"), person("cal")], shifts);
    // Ana was the only one with keys on Monday. That's missing whether or not Ben comes in.
    expect(ratings(out)).toEqual(["ben two safe", "ana tue safe"]);
    expect(unfilled(out)).toBe(2);
    expect(unfilled({ ...out, now: at(60) })).toBe(0);
  });

  it("knows what each person brings to a shift that needs several skills", () => {
    const both = ["keys", "till"];
    const staff = [person("ana", { skillIds: both }), person("ben"), person("cal")];
    expect(ratings(rota(staff, [on(0, "one", "ana", both), on(0, "two", "ben", both)]))).toEqual([
      "ana one breaks",
      "ben two safe",
    ]);
  });
});

describe("the weak spots", () => {
  it("lists each gap once, worst first, with everyone it's about", () => {
    const keys = { skillIds: ["keys"] };
    const staff = [
      person("ana", keys),
      person("ben", keys),
      // Cal can take the till on Monday, if Dee takes the floor. On Tuesday there's nobody for it.
      person("cal", { skillIds: ["till", "floor"] }),
      person("dee", { skillIds: ["floor"] }),
      person("eve"),
    ];
    const shifts = [
      on(0, "till", "eve"),
      on(0, "floor", "cal", ["floor"]),
      on(1, "keys 1", "ben", ["keys"]),
      on(1, "keys 2", "ana", ["keys"]),
      on(2, "till 2", "cal"),
    ];
    expect(listed(rota(staff, shifts))).toEqual([
      "Keys on Tuesday, 9am to 5pm, has no backup: ana,ben",
      "Till on Monday, 9am to 5pm, takes 2 calls to cover: eve",
    ]);
  });

  it("only names the shifts that would stay empty", () => {
    const staff = [person("ana", { skillIds: ["keys", "till"] }), person("ben")];
    const shifts = [on(0, "2nd by name", "ana", ["till"], [7, 11]), on(0, "1st by name", "ana", ["keys"], [12, 15])];
    expect(listed(rota(staff, shifts))).toEqual(["Keys on Monday, 12pm to 3pm, has no backup: ana"]);
    // Soonest first, whatever they're called.
    expect(listed(rota([staff[0]], shifts))).toEqual([
      "Till on Monday, 7am to 11am and Keys on Monday, 12pm to 3pm, have no backup: ana",
    ]);
  });

  it("says who it's about, however many there are", () => {
    expect(ifOut(["Ana"])).toBe("If Ana’s out");
    expect(ifOut(["Ana", "Ben", "Cal"])).toBe("If Ana, Ben or Cal’s out");
    expect(ifOut(["Ana", "Ben", "Cal", "Dee", "Eve"])).toBe("If any one of 5 people is out");
  });
});

describe("training that would help", () => {
  const training = (tested: TestWeek) =>
    trainingFor(tested, spotsIn(tested)).map(({ skillId, staffIds, clears }) => `${skillId} ${clears}: ${staffIds}`);

  it("says which skill clears the most, and everyone who could learn it", () => {
    const staff = [
      person("ana", { skillIds: ["keys", "till"] }),
      person("ben"),
      person("cal", { maxWeekMinutes: 480 }),
      person("dee", { skillIds: ["floor"] }),
    ];
    const shifts = [on(0, "mon", "ana", ["keys"]), on(1, "tue", "ana", ["keys"]), on(2, "wed", "dee", ["floor"])];
    // Cal only has the hours for one shift, and that's enough: it's one test at a time.
    expect(training(rota(staff, shifts))).toEqual(["keys 2: ben,cal,dee", "floor 1: ana,ben,cal"]);
    expect(training(rota(staff.slice(0, 1), shifts))).toEqual([]);
  });

  it("counts a gap only once everyone it's about has a backup", () => {
    const keys = { skillIds: ["keys"] };
    // Ben works on Monday too, so Ben can't be the one.
    const staff = [person("ana", keys), person("ben", keys), person("cal"), person("dee", { away: [range(0, 24)] })];
    expect(training(rota(staff, [on(0, "one", "ana", ["keys"]), on(0, "two", "ben", ["keys"])]))).toEqual(["keys 1: cal"]);
  });

  it("sees that whoever else is on the shift could bring the skill instead", () => {
    const both = ["keys", "till"];
    const staff = [person("ana", { skillIds: both }), person("ben"), person("cal")];
    // If Ben had keys, Cal could take Ana's place. If Cal had them, Cal could do it alone.
    expect(training(rota(staff, [on(0, "one", "ana", both), on(0, "two", "ben", both)]))).toEqual(["keys 1: ben,cal"]);
  });

  it("matches a full test with that one skill added, for lots of small teams", () => {
    const ids = skills.map(({ id }) => id);
    const found = { weak: 0, cleared: 0 };
    for (let seed = 0; seed < 150; seed++) {
      const next = random(seed);
      const pick = (n: number) => Math.floor(next() * n);
      const staff = Array.from({ length: 4 + pick(3) }, (_, i) =>
        person(["ana", "ben", "cal", "dee", "eve", "fay"][i], {
          skillIds: ids.filter((_, k) => k === pick(3) || next() < 0.3),
          maxWeekMinutes: [8, 16, 40][pick(3)] * 60,
          canAsk: next() < 0.7,
          away: next() < 0.2 ? [range(0, 24)] : [],
        }),
      );
      // One shift a day each, and some need two skills between the people on them.
      const shifts = [0, 1, 2].flatMap((day) => {
        const needs = [ids.slice(pick(3)).slice(0, 2), [ids[pick(3)]]];
        return staff.flatMap(({ id }, i) =>
          next() < 0.5 ? on(day, `${day}${id}`, next() < 0.9 ? id : null, needs[i % 2], [[9, 17], [14, 22]][pick(2)]) : [],
        );
      });
      const tested = rota(staff, shifts);
      for (const spot of spotsIn(tested).flatMap(({ results, ...spot }) => results.map((result) => ({ ...spot, results: [result] })))) {
        found.weak++;
        const claimed = new Set(trainingFor(tested, [spot]).flatMap(({ skillId, staffIds }) => staffIds.map((id) => `${id} ${skillId}`)));
        for (const { id, skillIds } of staff)
          for (const skillId of ids.filter((other) => !skillIds.includes(other))) {
            const team = {
              ...tested.team,
              staff: staff.map((other) => (other.id === id ? { ...other, skillIds: [...skillIds, skillId] } : other)),
            };
            const rating = rate(solve(inputFor({ ...tested, team }, spot.results[0].case), noClock));
            expect(claimed.has(`${id} ${skillId}`), `${id} learning ${skillId} in rota ${seed}`).toBe(rating === "safe");
            if (rating === "safe") found.cleared++;
          }
      }
    }
    // Enough of both, or this wouldn't show much.
    expect(found.weak).toBeGreaterThan(300);
    expect(found.cleared).toBeGreaterThan(100);
  });
});
