import { describe, expect, it } from "vitest";
import { findFault } from "@/solver/check";
import { plan } from "@/solver/plan";
import { openings } from "@/solver/rules";
import { solve } from "@/solver/solve";
import { findTrades } from "@/solver/trades";
import type { Change, Id, Repair, SolveInput } from "@/solver/types";
import { at, input, noClock, person, randomRota, range, shift } from "./helpers";

const keyOf = ({ changes }: Repair) => changes.map(({ shiftId, to }) => `${shiftId}>${to}`).sort().join();
/** "ben takes fri, ana takes sun" */
const said = ({ changes }: Repair) => changes.map(({ shiftId, to }) => `${to} takes ${shiftId}`).join(", ");
const swapsIn = (rota: SolveInput) => plan(rota, noClock).swaps.map(said);

/** Ana is out on Friday. Ben works Sunday, Cal works Thursday, and everyone has room for one more. */
const week = input({
  staff: [person("ana"), person("ben"), person("cal")],
  shifts: [shift("thu", 81, 89), shift("fri", 105, 113), shift("sun", 153, 161)],
  assignments: [
    { shiftId: "thu", staffId: "cal" },
    { shiftId: "fri", staffId: "ana" },
    { shiftId: "sun", staffId: "ben" },
  ],
  absences: [{ staffId: "ana", range: range(105, 113) }],
});
const withPerson = (id: Id, over: object) => ({
  ...week,
  staff: week.staff.map((other) => (other.id === id ? { ...other, ...over } : other)),
});
const benForSunday: Change = { shiftId: "fri", from: "ana", to: "ben", givesUp: "sun" };
const anaOnSunday: Change = { shiftId: "sun", from: "ben", to: "ana" };

describe("swapping shifts with whoever is out", () => {
  it("offers a swap next to the usual repair, and says what's given up for it", () => {
    const { result, swaps } = plan(week, noClock);
    expect(result.best.changes).toEqual([{ shiftId: "fri", from: "ana", to: "ben" }]);
    expect(swaps[0].changes).toEqual([benForSunday, anaOnSunday]);
    expect(swaps[0].score).toMatchObject({ uncovered: 0, peopleChanged: 2 });
    expect(swaps.map(said)).toEqual(["ben takes fri, ana takes sun", "cal takes fri, ana takes thu"]);
  });

  it("finds every swap there is, and only ones that could go ahead", () => {
    let several = 0;
    let both = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const random = randomRota(seed);
      // Out for just one shift each, so they could work at another time.
      const absences = random.absences.flatMap(({ staffId }) => {
        const own = random.assignments.find((assignment) => assignment.staffId === staffId);
        const first = random.shifts.find(({ id }) => id === own?.shiftId);
        return first ? [{ staffId, range: first }] : [];
      });
      const rota = { ...random, absences };
      const { best, alternatives } = solve(rota, noClock);
      const known = [best, ...alternatives];
      const opened = openings(rota).shiftIds;
      const expected = new Map<string, Repair>();
      for (const out of rota.assignments.filter(({ shiftId }) => opened.includes(shiftId)))
        for (const own of rota.assignments) {
          const pair = [out, own];
          if (own.staffId === out.staffId) continue;
          if (pair.some(({ staffId }) => rota.excludedStaffIds.includes(staffId))) continue;
          if (pair.some(({ shiftId }) => rota.shifts.find(({ id }) => id === shiftId)!.start <= rota.now)) continue;
          const isOpen = opened.includes(own.shiftId);
          if (isOpen) both++;
          const halves: Change[] = [
            { shiftId: out.shiftId, from: out.staffId, to: own.staffId, givesUp: isOpen ? undefined : own.shiftId },
            { shiftId: own.shiftId, from: own.staffId, to: out.staffId },
          ];
          // The two of them have to manage it on their own, whatever happens to any other shifts.
          const rest = opened.filter((id) => pair.every(({ shiftId }) => shiftId !== id));
          const locked = { ...rota, lockedChanges: halves };
          if (findFault(locked, halves, rest)) continue;
          const { best: repair } = solve(locked, noClock);
          if (repair.score.uncovered <= best.score.uncovered) expected.set(keyOf(repair), repair);
        }
      for (const repair of known) expected.delete(keyOf(repair));
      const found = findTrades(rota, known, noClock, Infinity);
      expect([seed, found.map(keyOf).sort()]).toEqual([seed, [...expected.keys()].sort()]);
      for (const { changes, uncoveredShiftIds } of found)
        expect([seed, findFault({ ...rota, lockedChanges: changes }, changes, uncoveredShiftIds)]).toEqual([seed, undefined]);
      if (found.length > 1) several++;
    }
    expect(several).toBeGreaterThan(20);
    expect(both).toBeGreaterThan(20);
  });

  it("never offers one that breaks a rule", () => {
    const withBen = "ben takes fri, ana takes sun";
    const withCal = "cal takes fri, ana takes thu";
    expect(swapsIn(withPerson("ben", { skillIds: ["bar"] }))).toEqual([withCal]);
    expect(swapsIn(withPerson("ben", { unavailable: [range(110, 112)] }))).toEqual([withCal]);
    expect(swapsIn({ ...week, excludedStaffIds: ["ben"] })).toEqual([withCal]);
    // Ana is away on Sunday, doesn't know the job on Thursday, or is out for the lot.
    expect(swapsIn(withPerson("ana", { unavailable: [range(150, 168)] }))).toEqual([withCal]);
    const bar = week.shifts.map((other) => (other.id === "thu" ? { ...other, skillIds: ["bar"] } : other));
    const cal = withPerson("cal", { skillIds: ["till", "bar"] });
    expect(swapsIn({ ...cal, shifts: bar })).toEqual([withBen]);
    expect(swapsIn({ ...week, absences: [{ staffId: "ana", range: range(0, 168) }] })).toEqual([]);
    expect(swapsIn({ ...week, excludedStaffIds: ["ana"] })).toEqual([]);
    // Thursday has started, and the other shift is in another week.
    expect(swapsIn({ ...week, now: at(82) })).toEqual([withBen]);
    const later = week.shifts.map((other) => (other.id === "sun" ? { ...other, weekKey: "2027-01-11" } : other));
    expect(swapsIn({ ...week, shifts: later })).toEqual([withCal]);
  });

  it("only counts the hours they'd end up with", () => {
    // Nobody has an hour to spare, so a swap is all there is. It's the best repair, and isn't listed twice.
    const full = { ...week, staff: week.staff.map((other) => ({ ...other, maxWeekMinutes: 480 })) };
    const all = (rota: SolveInput) => {
      const { result, swaps } = plan(rota, noClock);
      return [result.best, ...result.alternatives, ...swaps].map(said);
    };
    expect(all(full)[0]).toBe("ben takes fri, ana takes sun");
    expect(all(full)).toContain("cal takes fri, ana takes thu");
    expect(new Set(all(full)).size).toBe(all(full).length);
    // A longer shift in return would take Ana over.
    const longer = full.shifts.map((other) => (other.id === "thu" ? { ...other, start: at(78) } : other));
    const over = { ...full, shifts: longer, staff: full.staff.map((p) => (p.id === "cal" ? { ...p, maxWeekMinutes: 660 } : p)) };
    expect(all(over).join()).not.toContain("ana takes thu");
  });

  it("starts with whoever would be asked anyway, then people who are OK to ask", () => {
    const four = {
      ...week,
      staff: [...week.staff, person("dee", { recentCovers: 2 })],
      shifts: [...week.shifts, shift("sat", 129, 137), shift("wed", 57, 65)],
      assignments: [...week.assignments, { shiftId: "sat", staffId: "dee" }, { shiftId: "wed", staffId: "dee" }],
    };
    const names = (over: Partial<SolveInput> = {}) => swapsIn({ ...four, ...over }).map((words) => words.split(" ")[0]);
    // Dee's other shift comes after everyone's first.
    expect(names()).toEqual(["ben", "cal", "dee", "dee"]);
    expect(swapsIn(four)[2]).toBe("dee takes fri, ana takes sat");
    expect(names({ lastResortIds: ["ben"] })).toEqual(["cal", "dee", "ben", "dee"]);
    // Someone who wants extra shifts is asked first.
    const keen = four.staff.map((p) => (p.id === "dee" ? { ...p, volunteerWindows: [range(96, 120)] } : p));
    expect(names({ staff: keen })).toEqual(["dee", "ben", "cal", "dee"]);
  });

  it("never lists more than a few", () => {
    const people = Array.from({ length: 20 }, (_, i) => person(`p${i}`));
    const big = {
      ...week,
      staff: [...week.staff, ...people],
      shifts: [...week.shifts, ...people.map(({ id }) => shift(`${id}'s`, 57, 65))],
      assignments: [...week.assignments, ...people.map(({ id }) => ({ shiftId: `${id}'s`, staffId: id }))],
    };
    expect(plan(big, noClock).swaps).toHaveLength(5);
  });

  it("covers any other shifts too, or isn't offered", () => {
    // Ana is out on Thursday night as well, which only Dee can do.
    const two = {
      ...week,
      staff: [...week.staff, person("dee", { skillIds: ["bar"] })],
      shifts: [...week.shifts, shift("night", 91, 95, { skillIds: ["bar"] })],
      assignments: [...week.assignments, { shiftId: "night", staffId: "ana" }],
      absences: [{ staffId: "ana", range: range(90, 113) }],
      minRestMinutes: 0,
    };
    expect(swapsIn(two)).toEqual([
      "ben takes fri, dee takes night, ana takes sun",
      "cal takes fri, dee takes night, ana takes thu",
    ]);
    // Ben could do either of these, but not both. Swapping the early one would leave the other empty.
    const clash = input({
      staff: [person("ana"), person("ben"), person("cal", { skillIds: ["bar", "till"], unavailable: [range(110, 118)] })],
      shifts: [shift("early", 105, 109), shift("late", 110, 114), shift("sun", 153, 161)],
      assignments: [
        { shiftId: "early", staffId: "ana" },
        { shiftId: "late", staffId: "ana" },
        { shiftId: "sun", staffId: "ben" },
      ],
      absences: [{ staffId: "ana", range: range(96, 120) }],
    });
    expect(plan(clash, noClock).result.best.score.uncovered).toBe(0);
    expect(swapsIn(clash)).toEqual(["cal takes early, ben takes late, ana takes sun"]);
  });
});

describe("what people have said about a swap", () => {
  const yes = (...lockedChanges: Change[]) => ({ ...week, lockedChanges });

  it("can still turn a plain yes into a swap, with the same person", () => {
    const { result, swaps } = plan(yes({ shiftId: "fri", from: "ana", to: "cal" }), noClock);
    expect(said(result.best)).toBe("cal takes fri");
    expect(swaps.map(said)).toEqual(["cal takes fri, ana takes thu"]);
  });

  it("keeps to what was agreed when the other person hasn't answered", () => {
    const { result, swaps, withoutPromises } = plan(yes(benForSunday), noClock);
    // Cal has no reason to stay off Sunday, so they're asked before Ana, who is out on Friday.
    expect(said(result.best)).toBe("ben takes fri, cal takes sun");
    expect(result.best.changes[0]).toEqual(benForSunday);
    expect(swaps.map(said)).toEqual(["ben takes fri, ana takes sun"]);
    expect(withoutPromises).toBeUndefined();
  });

  it("has nothing else to offer once both have agreed", () => {
    const { result, swaps } = plan(yes(benForSunday, anaOnSunday), noClock);
    expect(result.best.changes).toEqual([benForSunday, anaOnSunday]);
    expect([result.lockedConflict, swaps]).toEqual([false, []]);
  });

  it("finds the other half if whoever is out said yes first", () => {
    const { result, swaps } = plan(yes(anaOnSunday), noClock);
    expect(result.best.changes).toEqual([benForSunday, anaOnSunday]);
    expect(swaps).toEqual([]);
  });

  it("never leaves someone with both shifts when they only agreed to swap", () => {
    // Ana says no to Sunday, and Cal is away then. Ben never said they'd do both.
    const away = withPerson("cal", { unavailable: [range(150, 168)] });
    const alone = { ...away, lockedChanges: [benForSunday], excludedStaffIds: ["ana"] };
    const { result, swaps, withoutPromises } = plan(alone, noClock);
    expect(result.best).toMatchObject({ changes: [benForSunday], uncoveredShiftIds: ["sun"] });
    expect(result.blockers).toContainEqual(expect.objectContaining({ shiftId: "sun", staffId: "ben", rule: "GIVEN_UP" }));
    expect(swaps).toEqual([]);
    // The manager can ask them, but it's a new question.
    expect(said(withoutPromises!.best)).toBe("ben takes fri");
  });

  it("leaves other people's promises alone", () => {
    const five = {
      ...week,
      staff: [...week.staff, person("dee")],
      shifts: [...week.shifts, shift("tue", 33, 41)],
      assignments: [...week.assignments, { shiftId: "tue", staffId: "ana" }],
      absences: [...week.absences, { staffId: "ana", range: range(33, 41) }],
      // Ben covers Tuesday and comes off Sunday for it, so Sunday can't pay for Friday too.
      lockedChanges: [
        { shiftId: "tue", from: "ana", to: "ben", givesUp: "sun" },
        { shiftId: "sun", from: "ben", to: "dee" },
      ],
    };
    const { result, swaps } = plan(five, noClock);
    expect(result.lockedConflict).toBe(false);
    for (const { changes } of swaps) expect(changes).toEqual(expect.arrayContaining(five.lockedChanges));
    expect(swaps.map(said)).toEqual(["cal takes fri, dee takes sun, ana takes thu, ben takes tue"]);
  });
});
