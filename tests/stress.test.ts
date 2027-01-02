import { describe, expect, it } from "vitest";
import { solve } from "@/solver/solve";
import { isWeak, rate, solveCase, stressCases } from "@/solver/stress";
import type { SolveInput } from "@/solver/types";
import { at, input, noClock, person, randomRota, randomTeam, range, shift } from "./helpers";

const week = Array.from({ length: 7 }, (_, d) => ({ key: `d${d}`, ...range(24 * d, 24 * d + 24) }));
const ratings = (base: SolveInput) =>
  stressCases(base, week).map(({ staffId, dayKey, absence }) => {
    const found = solve({ ...base, absences: [{ staffId, range: absence }] }, noClock);
    return `${staffId} ${dayKey} ${rate(found)}`;
  });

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
    const absences = [{ staffId: "a", range: range(0, 24) }];
    const base = input({ staff: [person("a"), person("b")], shifts: [early], assignments: [own("early", "a")], absences });
    const rating = rate(solve(base, () => Infinity));
    expect(rating).toBe("unknown");
    expect(isWeak({ rating })).toBe(false);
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
    const base = input({
      staff: [person("a")],
      shifts: [shift("night", 22, 30), shift("later", 45, 50)],
      assignments: [own("night", "a"), own("later", "a")],
    });
    expect(stressCases(base, week).map(({ dayKey, absence }) => ({ dayKey, ...absence }))).toEqual([
      { dayKey: "d0", start: at(0), end: at(30) },
      { dayKey: "d1", start: at(30), end: at(50) },
    ]);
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
