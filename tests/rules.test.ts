import { describe, expect, it } from "vitest";
import { gainRules, openings, rotaWarnings } from "@/solver/rules";
import type { Shift, SolveInput, Staff } from "@/solver/types";
import { at, input, person, range, shift } from "./helpers";

const rules = (staff: Staff, s: Shift, others: Shift[] = [], over: Partial<SolveInput> = {}) =>
  gainRules(staff, s, others, input({ staff: [staff], shifts: [s, ...others], ...over }));

const nine = shift("s", 9, 17);

describe("rules for taking on a shift", () => {
  it("needs the shift's skill", () => {
    expect(rules(person("a"), nine)).toEqual([]);
    expect(rules(person("a", { skillIds: ["kitchen"] }), nine)).toEqual(["MISSING_SKILL"]);
  });

  it("refuses overlaps, but not shifts that only touch", () => {
    const noRest = { minRestMinutes: 0 };
    expect(rules(person("a"), nine, [shift("o", 5, 8.9)], noRest)).toEqual([]);
    expect(rules(person("a"), nine, [shift("o", 5, 9)], noRest)).toEqual([]);
    expect(rules(person("a"), nine, [shift("o", 5, 9.1)], noRest)).toEqual(["OVERLAP"]);
  });

  it("needs 11 hours' rest, before and after", () => {
    expect(rules(person("a"), nine, [shift("o", 29, 33)])).toEqual([]);
    expect(rules(person("a"), nine, [shift("o", 28, 33)])).toEqual([]);
    expect(rules(person("a"), nine, [shift("o", 27.9, 33)])).toEqual(["REST"]);
    expect(rules(person("a"), nine, [shift("o", -6, -2)])).toEqual([]);
    expect(rules(person("a"), nine, [shift("o", -6, -1.9)])).toEqual(["REST"]);
  });

  it("stays within the week's hours", () => {
    const max = (hours: number) => person("a", { maxWeekMinutes: hours * 60 });
    const tuesday = shift("o", 33, 41);
    expect(rules(max(17), nine, [tuesday])).toEqual([]);
    expect(rules(max(16), nine, [tuesday])).toEqual([]);
    expect(rules(max(15.9), nine, [tuesday])).toEqual(["MAX_HOURS"]);
    expect(rules(max(8), nine, [{ ...tuesday, weekKey: "2027-01-11" }])).toEqual([]);
  });

  it("respects unavailable and absent times", () => {
    expect(rules(person("a", { unavailable: [range(17, 20)] }), nine)).toEqual([]);
    expect(rules(person("a", { unavailable: [range(16.9, 20)] }), nine)).toEqual(["UNAVAILABLE"]);
    const absent = (from: number) => ({ absences: [{ staffId: "a", range: range(from, 20) }] });
    expect(rules(person("a"), nine, [], absent(17))).toEqual([]);
    expect(rules(person("a"), nine, [], absent(16.9))).toEqual(["ABSENT"]);
  });

  it("never moves a shift that has started", () => {
    expect(rules(person("a"), nine, [], { now: at(8.9) })).toEqual([]);
    expect(rules(person("a"), nine, [], { now: at(9) })).toEqual(["ALREADY_STARTED"]);
    expect(rules(person("a"), nine, [], { now: at(9.1) })).toEqual(["ALREADY_STARTED"]);
  });

  it("still counts a change that was agreed before the shift started", () => {
    const late = { now: at(9.1), lockedChanges: [{ shiftId: "s", from: null, to: "a" }] };
    expect(rules(person("a"), nine, [], late)).toEqual([]);
    expect(rules(person("b"), nine, [], late)).toEqual(["ALREADY_STARTED"]);
    expect(rules(person("a"), shift("other", 9, 17), [], late)).toEqual(["ALREADY_STARTED"]);
  });

  it("leaves out people who said no", () => {
    const saidNo = { excludedStaffIds: ["a"] };
    expect(rules(person("a"), nine, [], saidNo)).toEqual(["EXCLUDED"]);
    // A no to something else doesn't undo an earlier yes.
    const saidYes = { lockedChanges: [{ shiftId: "s", from: null, to: "a" }] };
    expect(rules(person("a"), nine, [], { ...saidNo, ...saidYes })).toEqual([]);
  });

  it("measures rest in real hours when the clocks change", () => {
    // UK clocks go forward on 28 March 2027. 20:00 to 07:00 looks like 11 hours but is only 10.
    const late = { ...nine, id: "l", start: Date.parse("2027-03-27T14:00Z"), end: Date.parse("2027-03-27T20:00Z") };
    const early = { ...nine, id: "e", start: Date.parse("2027-03-28T07:00+01:00"), end: Date.parse("2027-03-28T13:00+01:00") };
    const now = { now: Date.parse("2027-03-27T00:00Z") };
    expect(rules(person("a"), early, [late], now)).toEqual(["REST"]);
  });
});

describe("absences", () => {
  const base = {
    staff: [person("a")],
    shifts: [shift("past", 1, 3), shift("mon", 9, 17), shift("night", 46, 54)],
    assignments: ["past", "mon", "night"].map((shiftId) => ({ shiftId, staffId: "a" })),
  };
  it("opens only the shifts that overlap and have not finished", () => {
    const opened = openings(input({ ...base, now: at(4), absences: [{ staffId: "a", range: range(0, 24) }] }));
    expect(opened.shiftIds).toEqual(["mon"]);
    expect(opened.staffIds).toEqual(["a"]);
  });
  it("still opens a finished shift if someone agreed to work it", () => {
    const absences = [{ staffId: "a", range: range(0, 24) }];
    const lockedChanges = [{ shiftId: "past", from: "a", to: "b" }];
    expect(openings(input({ ...base, now: at(4), absences, lockedChanges })).shiftIds).toEqual(["past", "mon"]);
  });
  it("opens an empty shift that's wanted, until it's over or someone is on it", () => {
    const wantedShiftIds = ["past", "mon", "night"];
    const assignments = [{ shiftId: "night", staffId: "a" }];
    const opened = openings(input({ ...base, now: at(4), assignments, wantedShiftIds }));
    expect(opened).toEqual({ shiftIds: ["mon"], staffIds: [] });
    expect(openings(input({ ...base, assignments })).shiftIds).toEqual([]);
  });
  it("opens an overnight shift that runs into the absence", () => {
    expect(openings(input({ ...base, absences: [{ staffId: "a", range: range(48, 72) }] })).shiftIds).toEqual(["night"]);
  });
});

it("warns about a rule already broken in the rota", () => {
  const shifts = [shift("x", 9, 17), shift("y", 20, 23)];
  const assignments = shifts.map((s) => ({ shiftId: s.id, staffId: "a" }));
  expect(rotaWarnings(input({ staff: [person("a")], shifts, assignments }))).toEqual([
    { staffId: "a", shiftId: "x", rule: "REST" },
    { staffId: "a", shiftId: "y", rule: "REST" },
  ]);
});
