import { describe, expect, it } from "vitest";
import { bruteForce } from "@/solver/bruteForce";
import { plan } from "@/solver/plan";
import { solve } from "@/solver/solve";
import { input, noClock, person, randomRota, range, shift } from "./helpers";

describe("against brute force", () => {
  const seeds = Array.from({ length: 500 }, (_, i) => i + 1);
  it("finds the same best repair on 500 random small rotas", () => {
    let chains = 0;
    for (const seed of seeds) {
      const rota = randomRota(seed);
      const { best, provenBest } = solve(rota, noClock);
      const key = best.changes.map(({ shiftId, to }) => `${shiftId}>${to}`).join();
      expect({ seed, provenBest, score: best.score, key }).toEqual({ seed, provenBest: true, ...bruteForce(rota) });
      if (best.changes.some(({ from }) => best.changes.some(({ to }) => to === from))) chains++;
    }
    expect(chains).toBeGreaterThan(30); // the random rotas really do exercise swaps
  });

  it("agrees when some changes are locked in", () => {
    for (const seed of seeds.slice(0, 200)) {
      const rota = randomRota(seed);
      const first = solve(rota, noClock).best.changes;
      if (first.length === 0) continue;
      const locked = { ...rota, lockedChanges: [first[0]] };
      locked.excludedStaffIds = rota.staff.map(({ id }) => id).filter((id) => id === first[1]?.to && id !== first[0].to);
      const { best, lockedConflict } = solve(locked, noClock);
      const truth = bruteForce(locked);
      expect({ seed, lockedConflict }).toEqual({ seed, lockedConflict: truth === undefined });
      if (truth) expect({ seed, score: best.score }).toEqual({ seed, score: truth.score });
    }
  });
});

const chain = input({
  staff: [
    person("sam", { skillIds: ["keys"] }),
    person("jo", { skillIds: ["keys", "till"] }),
    person("charlie"),
  ],
  shifts: [shift("open", 7, 13, { skillId: "keys" }), shift("late", 12, 18)],
  assignments: [{ shiftId: "open", staffId: "sam" }, { shiftId: "late", staffId: "jo" }],
  absences: [{ staffId: "sam", range: range(0, 24) }],
});

describe("solve", () => {
  it("swaps two people when nobody can cover directly", () => {
    const { best, provenBest } = solve(chain, noClock);
    expect(best.changes).toEqual([
      { shiftId: "late", from: "jo", to: "charlie" },
      { shiftId: "open", from: "sam", to: "jo" },
    ]);
    expect(best.uncoveredShiftIds).toEqual([]);
    expect(provenBest).toBe(true);
    expect(best.reasons).toContainEqual({
      staffId: "jo",
      code: "SWAP",
      values: { shiftId: "open", givesUp: "late", takenBy: "charlie" },
    });
  });

  it("says who is blocked, and why, when a shift can't be covered", () => {
    const { best, blockers } = solve({ ...chain, maxChainLength: 1 }, noClock);
    expect(best.uncoveredShiftIds).toEqual(["open"]);
    expect(blockers).toEqual([
      { shiftId: "open", staffId: "sam", rule: "ABSENT" },
      { shiftId: "open", staffId: "jo", rule: "OVERLAP" },
      { shiftId: "open", staffId: "charlie", rule: "MISSING_SKILL" },
    ]);
  });

  it("prefers a volunteer, then whoever has covered least, then staff ID", () => {
    const choose = (a: object, b: object) =>
      solve(
        input({
          staff: [person("sam"), person("a", a), person("b", b)],
          shifts: [shift("s", 9, 17)],
          assignments: [{ shiftId: "s", staffId: "sam" }],
          absences: [{ staffId: "sam", range: range(0, 24) }],
        }),
        noClock,
      ).best.changes[0].to;
    expect(choose({}, { volunteerWindows: [range(9, 17)], recentCovers: 5 })).toBe("b");
    expect(choose({}, { volunteerWindows: [range(10, 17)] })).toBe("a");
    expect(choose({ recentCovers: 1 }, {})).toBe("b");
    expect(choose({}, {})).toBe("a");
  });

  it("gives the same answer whatever order the rota arrives in", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const rota = randomRota(seed);
      const flipped = {
        ...rota,
        staff: rota.staff.toReversed(),
        shifts: rota.shifts.toReversed(),
        assignments: rota.assignments.toReversed(),
      };
      expect(solve(flipped, noClock).best).toEqual(solve(rota, noClock).best);
    }
  });

  it("does not let a rule already broken elsewhere block a repair", () => {
    const broken = [shift("x", 48, 56), shift("y", 57, 60)];
    const { best } = solve(
      {
        ...chain,
        shifts: [...chain.shifts, ...broken],
        assignments: [...chain.assignments, ...broken.map(({ id }) => ({ shiftId: id, staffId: "charlie" }))],
      },
      noClock,
    );
    expect(best.uncoveredShiftIds).toEqual([]);
  });

  it("still fills what it can when one shift is a dead end, even among many similar people", () => {
    const many = Array.from({ length: 16 }, (_, i) => person(`p${10 + i}`));
    const spread = many.map(({ id }, i) => shift(`s${id}`, 24 * (1 + (i % 4)) + 9, 24 * (1 + (i % 4)) + 17));
    const result = solve(
      input({
        staff: [person("sam", { skillIds: ["keys"] }), person("jo"), person("lee"), ...many],
        shifts: [
          shift("keys", 7, 14, { skillId: "keys" }),
          shift("till-1", 9, 17),
          shift("till-2", 9, 17),
          ...spread,
        ],
        assignments: [
          { shiftId: "keys", staffId: "sam" },
          { shiftId: "till-1", staffId: "jo" },
          { shiftId: "till-2", staffId: "lee" },
          ...many.map(({ id }) => ({ shiftId: `s${id}`, staffId: id })),
        ],
        absences: ["sam", "jo", "lee"].map((staffId) => ({ staffId, range: range(0, 24) })),
      }),
      noClock,
    );
    expect(result.best.uncoveredShiftIds).toEqual(["keys"]);
    expect(result.best.score.peopleChanged).toBe(2);
    expect(result.provenBest).toBe(true);
  });

  it("admits when it ran out of time", () => {
    const people = Array.from({ length: 12 }, (_, i) => person(`p${10 + i}`));
    const shifts = people.map(({ id }, i) => shift(`s${id}`, 24 * (i % 5) + 9, 24 * (i % 5) + 17));
    const busy = input({
      staff: people,
      shifts,
      assignments: people.map(({ id }) => ({ shiftId: `s${id}`, staffId: id })),
      absences: people.slice(0, 6).map(({ id }) => ({ staffId: id, range: range(0, 168) })),
      timeLimitMs: 5,
    });
    expect(solve(busy, () => 6).provenBest).toBe(false);
  });
});

describe("plan", () => {
  const cover = input({
    staff: ["sam", "a", "b"].map((id) => person(id)),
    shifts: [shift("s", 9, 17)],
    assignments: [{ shiftId: "s", staffId: "sam" }],
    absences: [{ staffId: "sam", range: range(0, 24) }],
  });

  it("moves on from someone who didn't answer, and comes back to them if needed", () => {
    const next = plan({ input: cover, noAnswerIds: ["a"] }, noClock);
    expect(next.result.best.changes[0].to).toBe("b");
    expect(next.tryAgainIds).toEqual([]);
    const back = plan({ input: { ...cover, excludedStaffIds: ["b"] }, noAnswerIds: ["a"] }, noClock);
    expect(back.result.best.changes[0].to).toBe("a");
    expect(back.tryAgainIds).toEqual(["a"]);
  });

  it("asks before dropping something already agreed", () => {
    // Jo agreed to open up, but nobody will take Jo's shift. Alex could open instead.
    const stuck = {
      ...chain,
      staff: [...chain.staff, person("zed", { skillIds: ["keys"] })],
      excludedStaffIds: ["charlie"],
      lockedChanges: [{ shiftId: "open", from: "sam", to: "jo" }],
    };
    const { result, withoutPromises } = plan({ input: stuck, noAnswerIds: [] }, noClock);
    expect(result.best.score.uncovered).toBe(1);
    expect(withoutPromises?.best.changes).toEqual([{ shiftId: "open", from: "sam", to: "zed" }]);
  });
});
