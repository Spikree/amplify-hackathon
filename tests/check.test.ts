import { describe, expect, it } from "vitest";
import { findFault } from "@/solver/check";
import { solve } from "@/solver/solve";
import type { Change, Id, SolveInput } from "@/solver/types";
import { at, input, noClock, person, randomRota, range, shift } from "./helpers";

/** Jo can open for Sam if Ben takes Jo's shift. Nobody but Sam can do the late one. */
const rota = input({
  staff: [
    person("sam", { skillIds: ["keys", "bar"] }),
    person("jo", { skillIds: ["keys", "till"] }),
    person("ben"),
    person("cal"),
  ],
  shifts: [
    shift("open", 7, 15, { skillIds: ["keys"] }),
    shift("day", 9, 17),
    shift("late", 40, 46, { skillIds: ["bar"] }),
    shift("cal's", 33, 41),
  ],
  assignments: [
    { shiftId: "open", staffId: "sam" },
    { shiftId: "day", staffId: "jo" },
    { shiftId: "late", staffId: "sam" },
    { shiftId: "cal's", staffId: "cal" },
  ],
  absences: [{ staffId: "sam", range: range(0, 48) }],
});
const swap: Change[] = [
  { shiftId: "day", from: "jo", to: "ben" },
  { shiftId: "open", from: "sam", to: "jo", givesUp: "day" },
];
const check = (over: Partial<SolveInput> = {}, changes = swap, uncovered: Id[] = ["late"]) =>
  findFault({ ...rota, lockedChanges: changes, ...over }, changes, uncovered);

describe("checking a repair before it's saved", () => {
  it("accepts what the solver offers, once everyone has said yes", () => {
    const { best } = solve(rota, noClock);
    expect([best.changes, best.uncoveredShiftIds]).toEqual([swap, ["late"]]);
    expect(check()).toBeUndefined();
    for (let seed = 1; seed <= 300; seed++) {
      const random = randomRota(seed);
      const { best, alternatives } = solve(random, noClock);
      for (const { changes, uncoveredShiftIds } of [best, ...alternatives])
        expect([seed, findFault({ ...random, lockedChanges: changes }, changes, uncoveredShiftIds)]).toEqual([seed, undefined]);
    }
  });

  it("refuses it if the rota is different now", () => {
    const without = (id: Id) => rota.assignments.filter(({ shiftId }) => shiftId !== id);
    const old = "OUT_OF_DATE";
    // Cal is out too, someone else is on the shift, nobody is, or it's gone.
    expect(check({ absences: [...rota.absences, { staffId: "cal", range: range(24, 48) }] })).toBe(old);
    expect(check({ assignments: [...without("day"), { shiftId: "day", staffId: "cal" }] })).toBe(old);
    expect(check({ assignments: without("open") })).toBe(old);
    expect(check({ shifts: rota.shifts.filter(({ id }) => id !== "day") })).toBe(old);
    // Sam can come in after all.
    expect(check({ absences: [] })).toBe(old);
  });

  it("refuses it if it was never a real repair", () => {
    const old = "OUT_OF_DATE";
    expect(check({}, swap, [])).toBe(old); // The late shift was forgotten.
    expect(check({}, swap, ["late", "late"])).toBe(old);
    expect(check({}, swap, ["late", "day"])).toBe(old);
    expect(check({}, [...swap, swap[0]])).toBe(old);
    // Cal would lose a shift for nothing.
    expect(check({}, [...swap, { shiftId: "cal's", from: "cal", to: "ben" }])).toBe(old);
    expect(check({}, swap, ["late", "cal's"])).toBe(old);
    expect(check({}, swap, ["late", "nothing"])).toBe(old);
  });

  it("covers every empty shift that was asked for", () => {
    const wanting = { shifts: [...rota.shifts, shift("spare", 57, 65)], wantedShiftIds: ["spare"] };
    const change = { shiftId: "spare", from: null, to: "ben" };
    expect(check(wanting, [...swap, change])).toBeUndefined();
    expect(check(wanting, swap, ["late", "spare"])).toBeUndefined();
    expect(check(wanting)).toBe("OUT_OF_DATE");
    // Someone has been put on it since, or nobody asked.
    expect(check({ ...wanting, assignments: [...rota.assignments, { shiftId: "spare", staffId: "cal" }] }, [...swap, change])).toBe("OUT_OF_DATE");
    expect(check({ ...wanting, wantedShiftIds: [] }, [...swap, change])).toBe("OUT_OF_DATE");
  });

  it("refuses it until everyone has said yes to exactly this", () => {
    expect(check({ lockedChanges: [] })).toBe("NOT_AGREED");
    expect(check({ lockedChanges: [swap[0]] })).toBe("NOT_AGREED");
    expect(check({ lockedChanges: [swap[0], { ...swap[1], to: "ben" }] })).toBe("NOT_AGREED");
  });

  it("never takes someone off a shift they didn't agree to give up", () => {
    const plain = { ...swap[1], givesUp: undefined };
    // Jo said yes to opening up, and nothing about their own shift.
    expect(check({ lockedChanges: [swap[0], plain] })).toBe("NOT_AGREED");
    expect(check({}, [swap[0], plain])).toBe("OUT_OF_DATE");
    expect(check({ lockedChanges: [plain] }, [plain], ["late", "day"])).toBe("OUT_OF_DATE");
    // Jo agreed to swap, so they can't be left with both.
    expect(check({ lockedChanges: [swap[1]] }, [plain], ["late"])).toBe("OUT_OF_DATE");
    expect(check({}, [swap[1]], ["late"])).toBe("OUT_OF_DATE");
    expect(check({}, [swap[1]], ["late", "day"])).toBeUndefined();
    // It has to be a shift of their own.
    const another = { ...swap[1], givesUp: "cal's" };
    expect(check({ lockedChanges: [another] }, [another], ["late", "cal's"])).toBe("OUT_OF_DATE");
  });

  it("refuses it if it would break a rule now", () => {
    const people = (id: Id, over: object) => ({
      staff: rota.staff.map((other) => (other.id === id ? { ...other, ...over } : other)),
    });
    const broken = "BREAKS_A_RULE";
    expect(check(people("ben", { unavailable: [range(9, 10)] }))).toBe(broken);
    expect(check(people("jo", { skillIds: ["till"] }))).toBe(broken);
    expect(check(people("jo", { maxWeekMinutes: 7 * 60 }))).toBe(broken);
    expect(check({ staff: rota.staff.filter(({ id }) => id !== "ben") })).toBe(broken);
    const another = { shifts: [...rota.shifts, shift("more", 20, 22)] };
    expect(check({ ...another, assignments: [...rota.assignments, { shiftId: "more", staffId: "ben" }] })).toBe(broken);
    // Nobody can cover their own shift while they're out.
    const own = [{ shiftId: "open", from: "sam", to: "sam" }];
    expect(check({}, own)).toBe(broken);
    // Someone else who's out can only help at another time.
    const out = (from: number, to: number) => ({ absences: [...rota.absences, { staffId: "cal", range: range(from, to) }] });
    const calHelps = [swap[1], { ...swap[0], to: "cal" }];
    expect(check(out(33, 41), calHelps, ["late", "cal's"])).toBeUndefined();
    expect(check(out(16, 41), calHelps, ["late", "cal's"])).toBe(broken);
  });

  it("allows shifts that started after everyone agreed", () => {
    expect(check({ now: at(12) })).toBeUndefined();
    expect(check({ now: at(20) }, swap)).toBeUndefined();
  });
});
