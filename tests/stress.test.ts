import { describe, expect, it } from "vitest";
import { dayRange, days, DEMO_START, team } from "@/demo/data";
import { freshHistory, solverInput } from "@/demo/session";
import { solve } from "@/solver/solve";
import {
  caseInput,
  isWeak,
  rankTraining,
  rate,
  solveCase,
  stressBase,
  stressCases,
  trainings,
  withTraining,
  type StressCase,
} from "@/solver/stress";
import type { SolveInput } from "@/solver/types";
import { at, input, noClock, person, randomRota, randomTeam, range, shift } from "./helpers";

const week = Array.from({ length: 7 }, (_, d) => ({ key: `d${d}`, ...range(24 * d, 24 * d + 24) }));
const test = (base: SolveInput, item: StressCase) => rate(solve(caseInput(base, item), noClock));
const ratings = (from: SolveInput) => {
  const base = stressBase(from);
  return stressCases(base, week).map((item) => `${item.staffId} ${item.dayKey} ${test(base, item)}`);
};

describe("rating each absence", () => {
  const early = shift("early", 9, 17);
  const own = (shiftId: string, staffId: string) => ({ shiftId, staffId });

  it("is safe when one person can cover, and breaks when nobody can", () => {
    const one = { shifts: [early], assignments: [own("early", "a")] };
    expect(ratings(input({ ...one, staff: [person("a"), person("b")] }))).toEqual(["a d0 safe"]);
    expect(ratings(input({ ...one, staff: [person("a")] }))).toEqual(["a d0 breaks"]);
  });

  it("is fragile when it takes two people", () => {
    const staff = [person("a", { skillIds: ["keys"] }), person("b", { skillIds: ["keys", "till"] }), person("c")];
    const shifts = [shift("open", 9, 17, { skillIds: ["keys"] }), shift("till", 9, 17)];
    const found = ratings(input({ staff, shifts, assignments: [own("open", "a"), own("till", "b")] }));
    expect(found).toEqual(["a d0 fragile", "b d0 safe"]);
  });

  it("is unknown, never safe or weak, when time ran out", () => {
    const base = input({ staff: [person("a"), person("b")], shifts: [early], assignments: [own("early", "a")] });
    const [item] = stressCases(stressBase(base), week);
    const rating = rate(solve(caseInput(base, item), () => Infinity));
    expect(rating).toBe("unknown");
    expect(isWeak({ rating })).toBe(false);
  });

  it("doesn't blame a test for a shift that was empty already", () => {
    const base = input({
      staff: [person("a"), person("b"), person("gone")],
      shifts: [early, shift("empty", 9, 17, { skillIds: ["keys"] }), shift("lost", 9, 17, { skillIds: ["keys"] })],
      assignments: [own("early", "a"), own("lost", "gone")],
      absences: [{ staffId: "gone", range: range(0, 24) }],
    });
    expect(ratings(base)).toEqual(["a d0 safe"]);
  });

  it("tests two shifts on one day as one absence", () => {
    const base = input({
      staff: [person("a"), person("b"), person("c")],
      shifts: [shift("s1", 7, 10), shift("s2", 12, 15)],
      assignments: [own("s1", "a"), own("s2", "a")],
      minRestMinutes: 0,
    });
    expect(ratings(base)).toEqual(["a d0 safe"]);
    // With 11 hours' rest, nobody can take both, so it needs two people.
    expect(ratings({ ...base, minRestMinutes: 660 })).toEqual(["a d0 fragile"]);
  });

  it("counts a night shift on the day it starts", () => {
    const base = stressBase(
      input({
        staff: [person("a")],
        shifts: [shift("night", 22, 30), shift("later", 45, 50)],
        assignments: [own("night", "a"), own("later", "a")],
      }),
    );
    expect(stressCases(base, week).map(({ dayKey, absence }) => ({ dayKey, ...absence }))).toEqual([
      { dayKey: "d0", start: at(0), end: at(30) },
      { dayKey: "d1", start: at(30), end: at(50) },
    ]);
  });

  it("tests the whole week, even once it has started", () => {
    const base = input({ staff: [person("a"), person("b")], shifts: [early], assignments: [own("early", "a")], now: at(100) });
    expect(ratings(base)).toEqual(["a d0 safe"]);
  });
});

describe("seeing when one person is enough", () => {
  const same = (rota: SolveInput) => {
    const searched = solve(rota, noClock);
    expect({ ...solveCase(rota, noClock), alternatives: [] }).toEqual({ ...searched, alternatives: [] });
    return rate(searched);
  };

  it("gives the same answer as the search, for 500 small rotas and some bigger ones", () => {
    const small = Array.from({ length: 500 }, (_, seed) => same(randomRota(seed)));
    const big = Array.from({ length: 12 }, (_, seed) => {
      const rota = randomTeam(seed, 15);
      // Half the time, some of them haven't said it's OK to ask.
      const lastResortIds = seed % 2 ? rota.staff.flatMap(({ id }, i) => (i % 3 ? id : [])) : [];
      const [out] = rota.absences;
      return same({ ...rota, lastResortIds, absences: [{ ...out, range: range(24 * (seed % 7), 24 * (seed % 7) + 24) }] });
    });
    // Enough of each, or this wouldn't show much.
    for (const rating of ["safe", "fragile", "breaks"])
      expect(small.filter((other) => other === rating).length).toBeGreaterThan(20);
    expect(big).toContain("safe");
  });

  it("only settles for a last resort when nobody else could do it, even with a swap", () => {
    const rota = (ben: string[]) =>
      input({
        staff: [person("ana"), person("ben", { skillIds: ben }), person("cal", { skillIds: ["floor"] }), person("dee")],
        shifts: [shift("till", 9, 17), shift("floor", 9, 17, { skillIds: ["floor"] })],
        assignments: [{ shiftId: "till", staffId: "ana" }, { shiftId: "floor", staffId: "ben" }],
        absences: [{ staffId: "ana", range: range(0, 24) }],
        lastResortIds: ["dee"],
      });
    // Ben can take the till if Cal takes the floor, and they're both happy to be asked.
    expect(same(rota(["till", "floor"]))).toBe("fragile");
    expect(same(rota(["floor"]))).toBe("safe");
  });
});

describe("training", () => {
  it("suggests nothing when nobody is missing a skill", () => {
    const base = input({ staff: [person("a")], shifts: [shift("s", 9, 17)] });
    expect(trainings(base)).toEqual([]);
    expect(rankTraining([], [], [])).toEqual([]);
  });

  it("ranks by weak spots made safe, then breaks fixed, then ID, and drops what helps nothing", () => {
    const options = ["d", "c", "b", "a"].map((staffId) => ({ staffId, skillId: "keys" }));
    const ranked = rankTraining(
      [{ rating: "breaks" }, { rating: "fragile" }],
      options,
      [["fragile", "fragile"], ["breaks", "safe"], ["safe", "unknown"], ["breaks", "unknown"]],
    );
    expect(ranked.map(({ staffId }) => staffId)).toEqual(["b", "c", "d"]);
    expect(ranked[0]).toMatchObject({ weakSpotsRemoved: 1, breaksRemoved: 1, unknown: 1 });
  });
});

describe("the demo week", () => {
  const base = stressBase(solverInput(freshHistory().now, DEMO_START));
  const cases = stressCases(base, days.map((key, day) => ({ key, ...dayRange(day) })));
  const results = cases.map((item) => ({ case: item, rating: test(base, item) }));
  const weak = results.filter(isWeak);
  const options = trainings(base);
  const after = options.map((option) => {
    const trained = withTraining(base, option);
    return cases.map((item) => test(trained, item));
  });
  const weakOnly = after.map((row) => row.filter((_, i) => isWeak(results[i])));

  it("rates every person on every day they work, with nothing unknown", () => {
    expect(results).toHaveLength(45);
    expect(results.filter(({ rating }) => rating === "unknown")).toEqual([]);
    expect(new Set(results.map(({ rating }) => rating))).toEqual(new Set(["safe", "fragile", "breaks"]));
  });
  it("never makes a safe day weak by adding a skill, so only weak spots need testing again", () => {
    for (const row of after)
      row.forEach((rating, i) => results[i].rating === "safe" && expect(rating).toBe("safe"));
  });
  it("has one training change that removes at least 3 weak spots", () => {
    const [top] = rankTraining(weak, options, weakOnly);
    expect(top.weakSpotsRemoved).toBeGreaterThanOrEqual(3);
    expect(team.find(({ id }) => id === top.staffId)!.skillIds).not.toContain(top.skillId);
  });
});
