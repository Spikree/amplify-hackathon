import { describe, expect, it } from "vitest";
import { bruteForce } from "@/solver/bruteForce";
import { plan } from "@/solver/plan";
import { solve } from "@/solver/solve";
import { gainRules, openings } from "@/solver/rules";
import { shareOut, type Offer, type Share } from "@/solver/shareOut";
import type { Repair, SolveInput } from "@/solver/types";
import {
  bigRota,
  input,
  noClock,
  person,
  random,
  randomRota,
  randomTeam,
  range,
  shift,
  stepClock,
} from "./helpers";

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

  it("agrees about empty shifts that need someone too", () => {
    let filled = 0;
    for (const seed of seeds.slice(0, 250)) {
      const rota = randomRota(seed);
      const [{ shiftId }, ...assignments] = rota.assignments;
      // Sometimes that's all there is to do, and sometimes someone is out as well.
      const wanting = { ...rota, assignments, wantedShiftIds: [shiftId], absences: seed % 2 ? rota.absences : [] };
      const { best, provenBest } = solve(wanting, noClock);
      const key = best.changes.map(({ shiftId, to }) => `${shiftId}>${to}`).join();
      expect({ seed, provenBest, score: best.score, key }).toEqual({ seed, provenBest: true, ...bruteForce(wanting) });
      const [change] = best.changes.filter((change) => change.shiftId === shiftId);
      if (change) expect([seed, change.from]).toEqual([seed, null]);
      if (change) filled++;
    }
    expect(filled).toBeGreaterThan(50);
  });

  it("agrees when shifts need more than one skill", () => {
    let strict = 0;
    for (const seed of seeds.slice(0, 250)) {
      const rota = randomRota(seed);
      // Some places need both skills, and for others either one will do.
      const shifts = rota.shifts.map((shift, i) =>
        (seed + i) % 3 ? { ...shift, skillIds: ["keys", "till"], mustHave: [[], ["keys"], ["keys", "till"]][(seed + i) % 4] ?? [] } : shift,
      );
      const several = { ...rota, shifts };
      const { best, provenBest } = solve(several, noClock);
      const key = best.changes.map(({ shiftId, to }) => `${shiftId}>${to}`).join();
      expect({ seed, provenBest, score: best.score, key }).toEqual({ seed, provenBest: true, ...bruteForce(several) });
      if (best.changes.some(({ shiftId }) => shifts.find(({ id }) => id === shiftId)!.skillIds.length > 1)) strict++;
    }
    expect(strict).toBeGreaterThan(50);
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

  it("agrees when someone has said which shift they'd give up", () => {
    let kept = 0;
    for (const seed of seeds) {
      const rota = randomRota(seed);
      const next = random(seed);
      const pick = <T,>(items: T[]) => items[Math.floor(next() * items.length)];
      const opened = openings(rota).shiftIds;
      const own = rota.assignments.filter(({ shiftId }) => !opened.includes(shiftId));
      if (!opened.length || !own.length) continue;
      const [shiftId, theirs] = [pick(opened), pick(own)];
      const from = rota.assignments.find((assignment) => assignment.shiftId === shiftId)!.staffId;
      const agreed = { shiftId, from, to: theirs.staffId, givesUp: theirs.shiftId };
      const locked = { ...rota, lockedChanges: [agreed] };
      const { best, lockedConflict } = solve(locked, noClock);
      const truth = bruteForce(locked);
      expect({ seed, lockedConflict }).toEqual({ seed, lockedConflict: truth === undefined });
      if (!truth) continue;
      kept++;
      const key = best.changes.map(({ shiftId, to }) => `${shiftId}>${to}`).join();
      expect({ seed, score: best.score, key }).toEqual({ seed, ...truth });
      expect(best.changes).toContainEqual(agreed);
      // Whatever happens to it, they don't get it back.
      expect(best.changes).not.toContainEqual(expect.objectContaining({ shiftId: agreed.givesUp, to: agreed.to }));
      expect([...best.changes.map(({ shiftId }) => shiftId), ...best.uncoveredShiftIds]).toContain(agreed.givesUp);
    }
    expect(kept).toBeGreaterThan(80);
  });
});

/** Everything wrong with a repair, checked from scratch. */
function faultsIn({ changes, uncoveredShiftIds }: Repair, rota: SolveInput) {
  const before = new Map(rota.assignments.map(({ shiftId, staffId }) => [shiftId, staffId]));
  const after = new Map(before);
  for (const id of uncoveredShiftIds) after.delete(id);
  for (const { shiftId, to } of changes) after.set(shiftId, to);
  const opened = openings(rota);
  const settled = [...changes.map(({ shiftId }) => shiftId), ...uncoveredShiftIds];
  return [
    ...opened.shiftIds.filter((id) => !settled.includes(id)).map((id) => `${id} was forgotten`),
    ...changes.flatMap(({ shiftId, from, to }) => {
      const own = rota.shifts.filter(({ id }) => id !== shiftId && after.get(id) === to);
      const broken = gainRules(
        rota.staff.find(({ id }) => id === to)!,
        rota.shifts.find(({ id }) => id === shiftId)!,
        own,
        rota,
      );
      return [
        ...broken.map((rule) => `${to} on ${shiftId}: ${rule}`),
        ...(from === (before.get(shiftId) ?? null) ? [] : [`${shiftId} wasn't ${from}'s`]),
        // Nobody loses a shift, unless they're out or it's what they give up for another.
        ...(from && !opened.shiftIds.includes(shiftId) && !changes.some((other) => other.to === from && other.givesUp === shiftId)
          ? [`${from} lost ${shiftId} for nothing`]
          : []),
      ];
    }),
  ];
}

describe("on bigger random teams", () => {
  const seeds = Array.from({ length: 30 }, (_, i) => i + 1);

  it("only offers repairs that follow every rule, and keeps what was agreed", () => {
    let kept = 0;
    for (const seed of seeds) {
      const rota = { ...randomTeam(seed, 12 + seed), timeLimitMs: 40 };
      const first = solve(rota, stepClock());
      for (const repair of [first.best, ...first.alternatives])
        expect({ seed, faults: faultsIn(repair, rota) }).toEqual({ seed, faults: [] });

      // The first two say yes, and the last says no.
      const people = [...new Set(first.best.changes.map(({ to }) => to))];
      const next = {
        ...rota,
        excludedStaffIds: people.slice(2).slice(-1),
        lastResortIds: rota.staff.slice(0, 5).map(({ id }) => id),
        lockedChanges: first.best.changes.filter(({ to }) => people.slice(0, 2).includes(to)),
      };
      const second = solve(next, stepClock());
      if (second.lockedConflict) continue;
      kept++;
      for (const repair of [second.best, ...second.alternatives]) {
        expect({ seed, faults: faultsIn(repair, next) }).toEqual({ seed, faults: [] });
        for (const agreed of next.lockedChanges) expect(repair.changes).toContainEqual(agreed);
      }
    }
    expect(kept).toBeGreaterThan(20);
  });
});

describe("shareOut", () => {
  it("finds the same best ways as trying everything", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const next = random(seed);
      const offers = [0, 1, 2, 3].map((person) =>
        [1, 2, 3, 4, 5, 6, 7].flatMap((shifts): Offer[] =>
          next() < 0.5 ? [{ person, shifts, cost: 1 + Math.floor(next() * 3) }] : [],
        ),
      );
      const all: Share[][] = Array.from({ length: 8 }, () => []);
      (function choose(person: number, covered: number, cost: number, who: number[]) {
        if (person === offers.length) return void all[covered].push({ cost, who });
        choose(person + 1, covered, cost, who);
        for (const offer of offers[person])
          if (!(offer.shifts & covered))
            choose(
              person + 1,
              covered | offer.shifts,
              cost + offer.cost,
              who.map((before, i) => (offer.shifts & (1 << i) ? person : before)),
            );
      })(0, 0, 0, [-1, -1, -1]);
      const best = all.map((ways) =>
        ways.sort((a, b) => a.cost - b.cost || a.who.join().localeCompare(b.who.join())).slice(0, 3),
      );
      expect({ seed, ways: shareOut(3, offers, 3) }).toEqual({ seed, ways: best });
    }
  });
});

const chain = input({
  staff: [
    person("sam", { skillIds: ["keys"] }),
    person("jo", { skillIds: ["keys", "till"] }),
    person("charlie"),
  ],
  shifts: [shift("open", 7, 13, { skillIds: ["keys"] }), shift("late", 12, 18)],
  assignments: [{ shiftId: "open", staffId: "sam" }, { shiftId: "late", staffId: "jo" }],
  absences: [{ staffId: "sam", range: range(0, 24) }],
});

describe("solve", () => {
  it("swaps two people when nobody can cover directly", () => {
    const { best, provenBest } = solve(chain, noClock);
    expect(best.changes).toEqual([
      { shiftId: "late", from: "jo", to: "charlie" },
      { shiftId: "open", from: "sam", to: "jo", givesUp: "late" },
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
      { shiftId: "open", staffId: "charlie", rule: "MISSING_SKILL", skillIds: ["keys"] },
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
          shift("keys", 7, 14, { skillIds: ["keys"] }),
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
    // Jo has to swap with Charlie, and there was no time to look for swaps.
    const { best, provenBest } = solve({ ...chain, timeLimitMs: 5 }, () => 6);
    expect(best.uncoveredShiftIds).toEqual(["open"]);
    expect(provenBest).toBe(false);
  });
});

describe("a whole week off", () => {
  // The clock moves on once for every 256 steps, so this is a small part of a real second.
  const quickly = (rota: ReturnType<typeof bigRota>) => solve({ ...rota, timeLimitMs: 400 }, stepClock());

  it.each([15, 40, 150])("fills every shift in a team of %i", (size) => {
    const { best, provenBest } = quickly(bigRota(size));
    // Nobody has room for more than one of them.
    expect(best.score).toMatchObject({ uncovered: 0, peopleChanged: 5 });
    expect(provenBest).toBe(true);
  });

  it("asks one person when one person can do it all", () => {
    const rota = bigRota(40);
    const { best } = quickly({ ...rota, staff: [...rota.staff, person("zoe")] });
    expect(new Set(best.changes.map(({ to }) => to))).toEqual(new Set(["zoe"]));
    expect(best.uncoveredShiftIds).toEqual([]);
  });

  it("offers other ways to do it", () => {
    const { best, alternatives } = quickly(bigRota(40));
    expect(alternatives).toHaveLength(2);
    for (const { score } of alternatives) expect(score.uncovered).toBe(best.score.uncovered);
  });

  it("covers several people on the same day", () => {
    const rota = bigRota(100);
    const tuesday = rota.assignments.filter(({ shiftId }) => shiftId.endsWith("-1")).slice(0, 4);
    const { best } = quickly({
      ...rota,
      absences: tuesday.map(({ staffId }) => ({ staffId, range: range(24, 48) })),
    });
    expect(best.score).toMatchObject({ uncovered: 0, peopleChanged: 4 });
  });

  /** Only Jo has keys as well. Jo is free for all of Sam's shifts except Wednesday's. */
  const keysNeeded = () => {
    const rota = bigRota(60);
    const own = shift("jo-2", 24 * 2 + 9, 24 * 2 + 17);
    return {
      ...rota,
      staff: [...rota.staff, person("jo", { skillIds: ["keys", "till"], maxWeekMinutes: 48 * 60 })],
      shifts: [...rota.shifts.map((s) => (s.id.startsWith("sam") ? { ...s, skillIds: ["keys"] } : s)), own],
      assignments: [...rota.assignments, { shiftId: "jo-2", staffId: "jo" }],
    };
  };

  it("swaps when simple covers aren't enough", () => {
    const { best } = quickly(keysNeeded());
    expect(best.score).toMatchObject({ uncovered: 0, peopleChanged: 2 });
    expect(best.changes.filter(({ to }) => to === "jo")).toHaveLength(5);
    expect(best.changes).toContainEqual(expect.objectContaining({ shiftId: "jo-2", from: "jo" }));
  });

  it("keeps a swap people have agreed to while it finds the rest", () => {
    // p011 is free on Wednesday, and has said yes to Jo's shift. Now p001 can't come in either.
    const agreed = { shiftId: "jo-2", from: "jo", to: "p011" };
    const rota = keysNeeded();
    const { best, lockedConflict } = quickly({
      ...rota,
      absences: [...rota.absences, { staffId: "p001", range: range(0, 168) }],
      lockedChanges: [agreed],
    });
    expect(lockedConflict).toBe(false);
    expect(best.changes).toContainEqual(agreed);
    expect(best.uncoveredShiftIds).toEqual([]);
  });
});

it("still makes a swap that was agreed before the shifts started", () => {
  const { best } = solve(chain, noClock);
  expect(best.changes).toHaveLength(2);
  const starts = chain.shifts.map(({ start }) => start);
  const late = { ...chain, now: Math.max(...starts) + 1 };
  expect(solve(late, noClock).best.changes).toEqual([]);
  const agreed = solve({ ...late, lockedChanges: best.changes }, noClock);
  expect([agreed.best.changes, agreed.lockedConflict]).toEqual([best.changes, false]);
});

describe("last resorts", () => {
  const cover = input({
    staff: ["sam", "a", "b"].map((id) => person(id)),
    shifts: [shift("mon", 9, 17), shift("tue", 33, 41)],
    assignments: ["mon", "tue"].map((shiftId) => ({ shiftId, staffId: "sam" })),
    absences: [{ staffId: "sam", range: range(0, 48) }],
  });

  it("are left alone when someone else can do it, even if that takes more people", () => {
    const { best } = solve(
      {
        ...cover,
        staff: [person("sam"), person("a"), person("b", { maxWeekMinutes: 480 }), person("c", { maxWeekMinutes: 480 })],
        lastResortIds: ["a"],
      },
      noClock,
    );
    expect(best.changes.map(({ to }) => to).sort()).toEqual(["b", "c"]);
    expect(best.score).toMatchObject({ uncovered: 0, lastResorts: 0, peopleChanged: 2 });
  });

  it("only get the shifts that nobody else can take", () => {
    const { best } = solve(
      { ...cover, staff: [person("sam"), person("a"), person("b", { maxWeekMinutes: 480 })], lastResortIds: ["a"] },
      noClock,
    );
    expect(best.score).toMatchObject({ uncovered: 0, lastResorts: 1, peopleChanged: 2 });
  });

  it("include whoever is out, but only for when they aren't", () => {
    // Jo has to give up Sunday to have the hours for Friday. Sam is only out on Friday.
    const jo = person("jo", { maxWeekMinutes: 960 });
    const week = input({
      staff: [person("sam"), jo],
      shifts: [shift("thu", 81, 89), shift("fri", 105, 112), shift("sun", 153, 161)],
      assignments: [
        { shiftId: "thu", staffId: "jo" },
        { shiftId: "fri", staffId: "sam" },
        { shiftId: "sun", staffId: "jo" },
      ],
      absences: [{ staffId: "sam", range: range(105, 112) }],
    });
    const { best } = solve(week, noClock);
    expect(best.changes).toEqual([
      { shiftId: "fri", from: "sam", to: "jo", givesUp: "sun" },
      { shiftId: "sun", from: "jo", to: "sam" },
    ]);
    expect(best.score).toMatchObject({ uncovered: 0, lastResorts: 1, peopleChanged: 2 });
    // Anyone else would do first.
    const other = { ...week, staff: [person("sam"), jo, person("zoe", { recentCovers: 9 })] };
    expect(solve(other, noClock).best.changes).toEqual([{ shiftId: "fri", from: "sam", to: "zoe" }]);
    // Out all week is out all week.
    const ill = { ...week, absences: [{ staffId: "sam", range: range(0, 168) }] };
    const { best: gap, alternatives } = solve(ill, noClock);
    expect(gap).toMatchObject({ changes: [], uncoveredShiftIds: ["fri"] });
    // The other way is for Jo to give up Sunday, which doesn't count towards their hours any more.
    expect(alternatives[0]).toMatchObject({ changes: [{ shiftId: "fri", to: "jo" }], uncoveredShiftIds: ["sun"] });
    expect(alternatives[0].reasons).toContainEqual({ staffId: "jo", code: "HOURS", values: { shiftId: "fri", minutes: 900, max: 960 } });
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
    const next = plan({ ...cover, lastResortIds: ["a"] }, noClock);
    expect(next.result.best.changes[0].to).toBe("b");
    const back = plan({ ...cover, excludedStaffIds: ["b"], lastResortIds: ["a"] }, noClock);
    expect(back.result.best.changes[0].to).toBe("a");
  });

  it("keeps an earlier yes when the same person says no to more", () => {
    // Everyone could do one more shift, except a, who has room for them all.
    const three = {
      ...cover,
      staff: [person("sam"), person("a"), ...["b", "c"].map((id) => person(id, { maxWeekMinutes: 480 }))],
      shifts: [shift("s", 9, 17), shift("t", 33, 41), shift("u", 57, 65)],
      assignments: ["s", "t", "u"].map((shiftId) => ({ shiftId, staffId: "sam" })),
      absences: [{ staffId: "sam", range: range(0, 72) }],
    };
    const agreed = { shiftId: "t", from: "sam", to: "a" };
    expect(solve({ ...three, lockedChanges: [agreed] }, noClock).best.score.peopleChanged).toBe(1);
    const { result, withoutPromises } = plan({ ...three, lockedChanges: [agreed], excludedStaffIds: ["a"] }, noClock);
    expect(result.best.changes).toEqual([
      { shiftId: "s", from: "sam", to: "b" },
      agreed,
      { shiftId: "u", from: "sam", to: "c" },
    ]);
    expect(withoutPromises).toBeUndefined();
  });

  it("asks before dropping something already agreed", () => {
    // Jo agreed to open up, but nobody will take Jo's shift. Alex could open instead.
    const stuck = {
      ...chain,
      staff: [...chain.staff, person("zed", { skillIds: ["keys"] })],
      excludedStaffIds: ["charlie"],
      lockedChanges: [{ shiftId: "open", from: "sam", to: "jo" }],
    };
    const { result, withoutPromises } = plan(stuck, noClock);
    expect(result.best.score.uncovered).toBe(1);
    expect(withoutPromises?.best.changes).toEqual([{ shiftId: "open", from: "sam", to: "zed" }]);
  });
});
