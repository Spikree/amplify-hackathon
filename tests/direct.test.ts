import { describe, expect, it } from "vitest";
import { bruteForce } from "@/solver/bruteForce";
import { findFault } from "@/solver/check";
import { findDirect } from "@/solver/direct";
import { plan } from "@/solver/plan";
import { gainRules, toCover } from "@/solver/rules";
import { solve } from "@/solver/solve";
import type { Change, Id, Repair, SolveInput } from "@/solver/types";
import { at, input, noClock, person, randomRota, range, shift } from "./helpers";

const said = ({ changes }: Repair) => changes.map(({ shiftId, to }) => `${to} takes ${shiftId}`).join(", ");
const directIn = (rota: SolveInput) => plan(rota, noClock).direct.map(said);

/**
 * Ana is out on Sunday. Ben works that afternoon and Cal has no hours left, so nobody can take the
 * morning and keep to every limit.
 */
const week = input({
  staff: [person("ana"), person("ben"), person("cal", { maxWeekMinutes: 480 })],
  shifts: [shift("thu", 81, 89), shift("sun am", 153, 156), shift("sun pm", 156, 161)],
  assignments: [
    { shiftId: "thu", staffId: "cal" },
    { shiftId: "sun am", staffId: "ana" },
    { shiftId: "sun pm", staffId: "ben" },
  ],
  absences: [{ staffId: "ana", range: range(144, 168) }],
  // Thursday is over, so it can't be moved.
  now: at(100),
});
const withPerson = (id: Id, over: object) => ({
  ...week,
  staff: week.staff.map((other) => (other.id === id ? { ...other, ...over } : other)),
});

describe("just asking one person", () => {
  it("offers people who'd keep their own shifts, and says which limit it goes past", () => {
    const { result, direct } = plan(week, noClock);
    expect(result.best.uncoveredShiftIds).toEqual(["sun am"]);
    // Working straight through comes before going over someone's hours.
    expect(direct.map(said)).toEqual(["ben takes sun am", "cal takes sun am"]);
    expect(direct[0].changes).toEqual([{ shiftId: "sun am", from: "ana", to: "ben", overLimits: true }]);
    expect(direct[0].score).toMatchObject({ uncovered: 0, peopleChanged: 1 });
    const facts = (repair: Repair, code: string) => repair.reasons.find((reason) => reason.code === code)?.values;
    expect(facts(direct[0], "RIGHT_BEFORE")).toEqual({ shiftId: "sun am", other: "sun pm" });
    expect(facts(direct[0], "REST")).toBeUndefined();
    expect(facts(direct[1], "HOURS")).toMatchObject({ minutes: 660, max: 480 });
  });

  it("isn't needed when the best repair already leaves everyone's shifts alone", () => {
    expect(directIn(withPerson("cal", { maxWeekMinutes: 2400 }))).toEqual([]);
  });

  it("offers one person instead of several", () => {
    // Only Ben has room, once Dee takes their afternoon.
    const chain = { ...week, staff: [...week.staff, person("dee", { maxWeekMinutes: 300 })] };
    const sam = { ...chain, staff: chain.staff.map((p) => (p.id === "dee" ? { ...p, maxWeekMinutes: 179 } : p)) };
    expect(said(plan(chain, noClock).result.best)).toBe("dee takes sun am");
    expect(directIn(chain)).toEqual([]);
    const bar = { ...sam, shifts: sam.shifts.map((s) => (s.id === "sun pm" ? { ...s, end: at(158) } : s)) };
    const { result, direct } = plan(bar, noClock);
    expect(said(result.best)).toBe("ben takes sun am, dee takes sun pm");
    expect(direct.map(said)).toEqual(["ben takes sun am", "dee takes sun am", "cal takes sun am"]);
  });

  it("never gets round the other rules", () => {
    const onlyCal = ["cal takes sun am"];
    expect(directIn(withPerson("ben", { skillIds: ["bar"] }))).toEqual(onlyCal);
    expect(directIn(withPerson("ben", { unavailable: [range(150, 155)] }))).toEqual(onlyCal);
    expect(directIn({ ...week, excludedStaffIds: ["ben"] })).toEqual(onlyCal);
    const clash = week.shifts.map((s) => (s.id === "sun pm" ? { ...s, start: at(155) } : s));
    expect(directIn({ ...week, shifts: clash })).toEqual(onlyCal);
    expect(directIn({ ...week, now: at(154) })).toEqual([]);
  });

  it("starts with people who are OK to ask, and leaves a short night until last", () => {
    expect(directIn({ ...week, lastResortIds: ["ben"] })).toEqual(["cal takes sun am", "ben takes sun am"]);
    // Ben finishes at 11pm on Saturday, so they'd be back after ten hours.
    const late = week.shifts.map((s) => (s.id === "sun pm" ? { ...s, ...range(135, 143) } : s));
    const { direct } = plan({ ...week, shifts: late }, noClock);
    expect(direct.map(said)).toEqual(["cal takes sun am", "ben takes sun am"]);
    expect(direct[1].reasons).toContainEqual({ staffId: "ben", code: "REST", values: { shiftId: "sun am", minutes: 600 } });
  });

  it("keeps what someone agreed to, and everything else people have promised", () => {
    const yes: Change = { shiftId: "sun am", from: "ana", to: "ben", overLimits: true };
    const agreed = { ...week, lockedChanges: [yes] };
    const { result, direct, swaps } = plan(agreed, noClock);
    expect(result).toMatchObject({ lockedConflict: false, best: { changes: [yes], uncoveredShiftIds: [] } });
    expect([direct, swaps]).toEqual([[], []]);
    expect(findFault(agreed, [yes], [])).toBeUndefined();
    // A plain yes isn't enough, and neither is the same change without saying so.
    const plain = { ...yes, overLimits: undefined };
    expect(findFault(agreed, [plain], [])).toBe("NOT_AGREED");
    expect(findFault({ ...week, lockedChanges: [plain] }, [plain], [])).toBe("BREAKS_A_RULE");
    // They can't be in two places, whatever they agreed to.
    const clash = agreed.shifts.map((s) => (s.id === "sun pm" ? { ...s, start: at(155) } : s));
    expect(findFault({ ...agreed, shifts: clash }, [yes], [])).toBe("BREAKS_A_RULE");
    expect(solve({ ...agreed, shifts: clash }, noClock).lockedConflict).toBe(true);
  });

  it("leaves everyone else's shifts alone, however many there are to cover", () => {
    let offered = 0;
    let several = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const rota = randomRota(seed);
      const { best, alternatives } = solve(rota, noClock);
      const open = toCover(rota);
      for (const { changes, uncoveredShiftIds, score } of findDirect(rota, [best, ...alternatives], noClock)) {
        offered++;
        if (changes.length > 1) several++;
        expect([seed, [...changes.map(({ shiftId }) => shiftId), ...uncoveredShiftIds].sort()]).toEqual([seed, [...open].sort()]);
        expect(uncoveredShiftIds.length).toBeLessThanOrEqual(best.uncoveredShiftIds.length);
        expect([seed, findFault({ ...rota, lockedChanges: changes }, changes, uncoveredShiftIds)]).toEqual([seed, undefined]);
        // Once everyone has agreed, it's still the same repair.
        const again = solve({ ...rota, lockedChanges: changes }, noClock);
        expect([seed, again.best.changes, again.best.score.peopleChanged]).toEqual([seed, changes, score.peopleChanged]);
      }
    }
    expect(offered).toBeGreaterThan(100);
    expect(several).toBeGreaterThan(20);
  });

  it("finds the same best repair as trying everything, once someone has agreed to go past a limit", () => {
    let tried = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const rota = randomRota(seed);
      const held = (id: Id) => rota.shifts.filter((s) => rota.assignments.some((a) => a.shiftId === s.id && a.staffId === id));
      const yes = toCover(rota).flatMap((shiftId) =>
        rota.staff.flatMap((p): Change[] => {
          const wanted = rota.shifts.find(({ id }) => id === shiftId)!;
          const broken = gainRules(p, wanted, held(p.id).filter((s) => s !== wanted), rota);
          const from = rota.assignments.find((a) => a.shiftId === shiftId)?.staffId ?? null;
          return broken.length && broken.every((rule) => rule === "REST" || rule === "MAX_HOURS")
            ? [{ shiftId, from, to: p.id, overLimits: true }]
            : [];
        }),
      )[0];
      if (!yes) continue;
      tried++;
      const agreed = { ...rota, lockedChanges: [yes] };
      const { best, lockedConflict } = solve(agreed, noClock);
      const expected = bruteForce(agreed);
      expect([seed, lockedConflict]).toEqual([seed, !expected]);
      if (expected) expect([seed, best.score]).toEqual([seed, expected.score]);
    }
    expect(tried).toBeGreaterThan(50);
  });
});
