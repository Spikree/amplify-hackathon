import { describe, expect, it } from "vitest";
import {
  askedAbout,
  callList,
  chosenRepair,
  givenUpIn,
  indexOf,
  keyOf,
  optionsFor,
  promisesFor,
  readyToApply,
  tradesIn,
  type Arranging,
} from "@/repair/calls";
import { skillJobs, solverInput, whoIsOut, withAnswer, type Answer } from "@/repair/saved";
import { aboutWords, changeWords, needWords, resultWords, stepWords, teamVoice } from "@/repair/team";
import {
  askFor,
  duration,
  giveUpWords,
  limitWords,
  inOrder,
  swapWords,
  together,
  whyNobody,
  whyThem,
  type Voice,
} from "@/repair/words";
import { placeShifts, type RotaPerson, type RotaTeam } from "@/rota/week";
import { plan } from "@/solver/plan";
import { openings } from "@/solver/rules";
import type { Change, Id, Reason, Repair } from "@/solver/types";
import { at, noClock, range } from "./helpers";

const change = (shiftId: Id, to: Id, from: Id | null = "ana"): Change => ({ shiftId, from, to });
const repair = (...changes: Change[]): Repair => ({
  changes,
  uncoveredShiftIds: [],
  score: { uncovered: 0, lastResorts: 0, peopleChanged: 0, nonVolunteers: 0, recentCovers: 0, minutesMoved: 0 },
  reasons: [],
});

/** Two people swap: `to` covers for Ana, who works `back` in return. */
const swapOf = (shiftId: Id, to: Id, back: Id): Change[] => [
  { ...change(shiftId, to), givesUp: back },
  change(back, "ana", to),
];

describe("who to call", () => {
  const starts: Record<Id, number> = { late: 3, early: 1, noon: 2, "cal's": 4, "ben's": 5 };
  const startOf = (id: Id) => starts[id];
  const best = repair(change("late", "ben"), change("early", "cal"), change("noon", "ben"));
  const other = repair(change("late", "ben"), change("early", "ben"), change("noon", "ben"));
  const arranging = (over: Partial<Arranging> = {}): Arranging => ({
    plan: { result: { best, alternatives: [other], provenBest: true, blockers: [], lockedConflict: false }, swaps: [], direct: [] },
    planning: false,
    chosen: 0,
    agreed: [],
    noAnswer: [],
    ...over,
  });

  it("lists each person once, soonest shift first", () => {
    const calls = callList(arranging({ noAnswer: ["ben"] }), startOf);
    expect(calls.map(({ staffId }) => staffId)).toEqual(["cal", "ben"]);
    expect(calls[1]).toMatchObject({ tryAgain: true, changes: [change("noon", "ben"), change("late", "ben")] });
  });

  it("only asks about what they haven't said yes to", () => {
    const some = callList(arranging({ agreed: [change("late", "ben")] }), startOf)[1];
    expect(askedAbout(some)).toEqual([change("noon", "ben")]);
    // Once it's all agreed, another answer means they've changed their mind.
    const all = callList(arranging({ agreed: [change("late", "ben"), change("noon", "ben")] }), startOf)[1];
    expect(all.toAsk).toEqual([]);
    expect(askedAbout(all)).toEqual(all.changes);
  });

  it("only offers repairs that keep every promise", () => {
    expect(optionsFor(arranging()).map(({ index }) => index)).toEqual([0, 1]);
    expect(optionsFor(arranging({ agreed: [change("early", "cal")] }))).toEqual([{ repair: best, index: 0, isSwap: false, isDirect: false }]);
    const second = arranging({ chosen: 1, agreed: [change("early", "ben")] });
    expect(optionsFor(second)).toEqual([{ repair: other, index: 1, isSwap: false, isDirect: false }]);
    expect(chosenRepair(second)).toBe(other);
  });

  it("can turn a yes into a swap, but has to ask them again", () => {
    const swaps = [repair(...swapOf("early", "cal", "cal's")), repair(...swapOf("early", "ben", "ben's"))];
    const swapping = (over: Partial<Arranging>) => {
      const made = arranging(over);
      return { ...made, plan: { ...made.plan!, swaps } };
    };
    const left = (agreed: Change[]) => optionsFor(swapping({ agreed })).map(({ index }) => index);
    expect(optionsFor(swapping({})).map(({ isSwap }) => isSwap)).toEqual([false, false, true, true]);
    // The best repair can be a swap too.
    const needed = { ...arranging().plan!.result, best: swaps[0] };
    expect(optionsFor(arranging({ plan: { result: needed, swaps: [], direct: [] } }))[0].isSwap).toBe(true);
    // Cal has said they'll cover. They haven't heard that Ana could work one of theirs.
    const promised = swapping({ agreed: [change("early", "cal")], chosen: 2 });
    expect(left(promised.agreed)).toEqual([0, 2]);
    const [cal, ana] = callList(promised, startOf);
    expect(cal).toMatchObject({ staffId: "cal", toAsk: cal.changes, saidYes: cal.changes });
    expect(ana).toMatchObject({ staffId: "ana", toAsk: [change("cal's", "ana", "cal")], saidYes: [] });
    expect(readyToApply(swapping({ chosen: 2, agreed: [change("early", "cal"), change("cal's", "ana", "cal")] }))).toBe(false);
    // A yes to the swap isn't a yes to covering and keeping their own shift.
    expect(left([swaps[0].changes[0]])).toEqual([0, 2]);
    expect(readyToApply(swapping({ chosen: 2, agreed: swaps[0].changes }))).toBe(true);
    expect(readyToApply(swapping({ chosen: 0, agreed: [swaps[0].changes[0], ...best.changes.slice(2)] }))).toBe(false);
  });

  it("finds the one that was picked again in a new plan", () => {
    const { plan } = arranging();
    expect(indexOf(plan!, keyOf(other))).toBe(1);
    expect(indexOf(plan!, null)).toBe(0);
    expect(indexOf({ ...plan!, result: { ...plan!.result, alternatives: [] } }, keyOf(other))).toBe(0);
    expect(keyOf({ ...other, uncoveredShiftIds: ["noon"] })).not.toBe(keyOf(other));
  });

  it("knows who's let down when cover isn't needed after all", () => {
    const [cover, back] = swapOf("early", "ben", "ben's");
    const agreed = [back, cover, change("noon", "cal")];
    expect(promisesFor(agreed, ({ shiftId }) => shiftId === "early")).toEqual([cover, back]);
    expect(promisesFor(agreed, ({ shiftId }) => shiftId === "noon")).toEqual([change("noon", "cal")]);
    expect(promisesFor(agreed, () => true)).toHaveLength(3);
  });

  it("is ready only when everyone in it has said yes", () => {
    expect(readyToApply(arranging({ agreed: best.changes.slice(1) }))).toBe(false);
    expect(readyToApply(arranging({ agreed: best.changes }))).toBe(true);
    expect(readyToApply(arranging({ agreed: best.changes, chosen: 1 }))).toBe(false);
    expect(readyToApply(arranging({ agreed: best.changes, planning: true }))).toBe(false);
    expect(readyToApply({ ...arranging(), plan: undefined })).toBe(false);
  });
});

const person = (id: Id, over: Partial<RotaPerson> = {}): RotaPerson => ({
  id,
  name: id,
  skillIds: ["till"],
  maxWeekMinutes: 2400,
  away: [],
  canAsk: true,
  ...over,
});
const team = (...staff: RotaPerson[]): RotaTeam => ({
  zone: "Europe/London",
  minRestMinutes: 660,
  skills: [{ id: "till", name: "Till" }],
  staff,
  hours: [],
});

describe("what the solver is asked", () => {
  const shifts = [
    { id: "mon", week: "2027-01-04", skillIds: ["till"], staffId: "ana", ...range(9, 17) },
    { id: "tue", week: "2027-01-04", skillIds: ["till"], staffId: "ana", ...range(33, 41) },
  ];
  const ask = (staff: RotaPerson[], answers: Answer[] = [], covers = {}, wanted: Id[] = []) =>
    solverInput({
      team: team(...staff),
      shifts: [...shifts, { ...shifts[1], id: "empty", staffId: null, ...range(57, 65) }],
      repair: {
        out: [{ id: "a", staffId: "ana", range: range(0, 48) }],
        wanted: wanted.map((shiftId) => ({ shiftId })),
        answers,
        covers,
      },
      now: at(0),
    });
  const said = (staffId: Id, reply: Answer["reply"], shiftId = "mon"): Answer => ({ staffId, shiftId, reply });

  it("opens every shift they're out for", () => {
    expect(openings(ask([person("ana"), person("ben")])).shiftIds).toEqual(["mon", "tue"]);
  });

  it("only turns to people who aren't OK to ask when nobody else can do it", () => {
    const best = (...staff: RotaPerson[]) => plan(ask([person("ana"), ...staff]), noClock).result.best;
    const shy = person("ben", { canAsk: false });
    expect(best(shy, person("cal")).changes.map(({ to }) => to)).toEqual(["cal", "cal"]);
    expect(best(shy, person("cal", { skillIds: [] })).changes.map(({ to }) => to)).toEqual(["ben", "ben"]);
  });

  it("knows a no from no answer, and goes by the last thing they said", () => {
    const { excludedStaffIds, lastResortIds } = ask(
      [person("ana"), person("ben"), person("cal"), person("dee")],
      [said("ben", "no"), said("cal", "no_answer"), said("dee", "no_answer"), said("dee", "yes", "tue")],
    );
    expect(excludedStaffIds).toEqual(["ben"]);
    expect(lastResortIds).toEqual(["cal"]);
  });

  it("keeps each yes, unless there's nothing left to change", () => {
    const { lockedChanges } = ask(
      [person("ana"), person("ben")],
      [said("ben", "yes"), said("ben", "yes", "gone"), said("ana", "yes", "tue")],
    );
    expect(lockedChanges).toEqual([change("mon", "ben")]);
  });

  it("remembers what someone would give up, while it's still theirs", () => {
    const own = { ...shifts[1], id: "fri", staffId: "ben", ...range(105, 113) };
    const people = [person("ana"), person("ben")];
    const asking = (staffId: Id | null, givesUp = "fri") =>
      solverInput({
        team: team(...people),
        shifts: [...shifts, { ...own, staffId }],
        repair: {
          out: [{ id: "a", staffId: "ana", range: range(9, 17) }],
          wanted: [],
          answers: withAnswer([], "ben", [{ shiftId: "mon", givesUp }], "yes"),
          covers: {},
        },
        now: at(0),
      }).lockedChanges;
    expect(asking("ben")).toEqual([{ ...change("mon", "ben"), givesUp: "fri" }]);
    expect(asking("ana")).toEqual([change("mon", "ben")]);
    expect(asking(null)).toEqual([change("mon", "ben")]);
  });

  it("keeps only the newest answer about each shift", () => {
    const first = withAnswer([], "ben", [{ shiftId: "mon", givesUp: "fri" }, { shiftId: "tue" }], "yes");
    expect(first).toMatchObject([{ shiftId: "mon", reply: "yes", givesUp: "fri" }, { shiftId: "tue", reply: "yes" }]);
    const second = withAnswer(first, "ben", [{ shiftId: "mon", givesUp: "fri" }], "no");
    expect(second).toEqual([first[1], { staffId: "ben", shiftId: "mon", reply: "no", givesUp: null, overLimits: false }]);
    expect(withAnswer(first, "cal", [{ shiftId: "mon" }], "no")).toHaveLength(3);
  });

  it("makes each skill a shift needs one person's job", () => {
    const people = { ana: ["keys", "till"], ben: ["till"], cal: ["till"], dee: ["keys"] };
    const staff = Object.entries(people).map(([id, skillIds]) => ({ id, skillIds }));
    const jobs = (on: (Id | null)[], out: Id[] = [], skillIds = ["keys", "till"]) => {
      const places = on.map((staffId, i) => ({ id: `${i}`, week: "2027-01-04", skillIds, staffId, ...range(9, 17) }));
      const found = skillJobs(places, staff, out.map((staffId) => ({ staffId, range: range(0, 24) })));
      return places.map(({ id }) => found.get(id)?.join());
    };
    // On their own, whoever takes over needs both.
    expect(jobs(["ana"], ["ana"])).toEqual(["keys,till"]);
    // Ben is staying, and brings the till.
    expect(jobs(["ana", "ben"], ["ana"])).toEqual(["keys", "till"]);
    expect(jobs(["ana", "ben"], ["ben"])).toEqual(["keys,till", ""]);
    // Both are out, so they're shared out again.
    expect(jobs(["ana", "ben"], ["ana", "ben"])).toEqual(["keys", "till"]);
    // Empty places bring whatever is missing.
    expect(jobs(["ben", null])).toEqual(["till", "keys"]);
    expect(jobs([null, null])).toEqual(["keys", "till"]);
    expect(jobs([null])).toEqual(["keys,till"]);
    // Nobody had keys, so losing Ben doesn't mean finding them.
    expect(jobs(["ben", "cal"], ["ben"])).toEqual(["", "till"]);
    // With one skill, everyone on the shift needs it anyway.
    expect(jobs(["ana"], ["ana"], ["till"])).toEqual([undefined]);
    // Someone who has left the team brings nothing.
    expect(jobs(["gone", "dee", null])).toEqual(["", "keys", "till"]);
  });

  it("finds cover with the skills that are missing, not all of them", () => {
    const both = ["keys", "till"];
    const places = [
      { id: "one", week: "2027-01-04", skillIds: both, staffId: "ana", ...range(9, 17) },
      { id: "two", week: "2027-01-04", skillIds: both, staffId: "ben", ...range(9, 17) },
    ];
    const cover = (out: Id, ...staff: RotaPerson[]) =>
      plan(
        solverInput({
          team: team(person("ana", { skillIds: both }), person("ben"), ...staff),
          shifts: places,
          repair: { out: [{ id: "a", staffId: out, range: range(0, 24) }], wanted: [], answers: [], covers: {} },
          now: at(0),
        }),
        noClock,
      ).result;
    const [cal, dee] = [person("cal"), person("dee", { skillIds: ["keys"] })];
    // Dee doesn't know the till, but Ben is there for that.
    expect(cover("ana", cal, dee).best.changes).toEqual([change("one", "dee", "ana")]);
    expect(cover("ana", cal).best.uncoveredShiftIds).toEqual(["one"]);
    expect(cover("ana", cal).blockers).toContainEqual({ shiftId: "one", staffId: "cal", rule: "MISSING_SKILL", skillIds: ["keys"] });
    // Ana can do everything, so Ben's place can go to anyone who can do something.
    expect(cover("ben", dee).best.changes).toEqual([change("two", "dee", "ben")]);
    expect(cover("ben", person("eve", { skillIds: ["bar"] })).best.uncoveredShiftIds).toEqual(["two"]);
  });

  it("only finds someone for an empty shift if a manager wants that", () => {
    const people = [person("ana"), person("ben")];
    const yes = [said("ben", "yes", "empty")];
    expect(ask(people, yes).lockedChanges).toEqual([]);
    const wanting = ask(people, yes, {}, ["empty"]);
    expect(wanting.lockedChanges).toEqual([change("empty", "ben", null)]);
    expect(openings(wanting).shiftIds).toEqual(["mon", "tue", "empty"]);
  });

  it("is fair to whoever has covered most lately", () => {
    const { result } = plan(ask([person("ana"), person("ben"), person("cal")], [], { ben: 2 }), noClock);
    expect(result.best.changes.map(({ to }) => to)).toEqual(["cal", "cal"]);
  });
});

describe("words", () => {
  const voice: Voice = {
    nameOf: (id) => id.toUpperCase(),
    shiftName: (id) => `Till on ${id}`,
    shiftNames: (ids) => ids.map((id) => `Till on ${id}`),
    has: (ids) => `has ${ids.join(" and ")}`,
    lacks: (skillIds) => `Doesn’t have ${skillIds.join(" or ")}`,
    minRestMinutes: 600,
  };

  it("says how long it took, without too much detail", () => {
    const [second, minute] = [1000, 60_000];
    expect([0, 45 * second, minute, 65 * second, 60 * minute, 125 * minute + second, 1500 * minute].map(duration)).toEqual(
      ["1 second", "45 seconds", "1 minute", "1 minute 5 seconds", "1 hour", "2 hours 5 minutes", "1 day 1 hour"],
    );
  });

  it("goes by day, with whoever covers the cover straight after", () => {
    const starts: Record<Id, number> = { mon: 1, tue: 2, wed: 3, thu: 4 };
    const fix = repair(change("tue", "dee", "cal"), change("thu", "eve"), change("wed", "cal", "ben"), change("mon", "ben"));
    expect(inOrder(fix, (id) => starts[id]).map(({ to }) => to)).toEqual(["ben", "cal", "dee", "eve"]);
    // Two people can swap with each other.
    const ring = repair(change("tue", "cal", "ben"), change("mon", "ben", "cal"));
    expect(inOrder(ring, (id) => starts[id]).map(({ to }) => to)).toEqual(["ben", "cal"]);
  });

  it("says the same cover on several days in one sentence", () => {
    const week = "2027-01-04";
    const shift = (id: Id, day: number, hours = [9, 17]) => ({
      ...{ id, week, skillIds: ["till"], staffId: "ana" },
      ...range(24 * day + hours[0], 24 * day + hours[1]),
    });
    const shifts = [shift("mon", 0), shift("tue", 1), shift("also tue", 1), shift("wed", 2), shift("late", 3, [12, 20])];
    const real = teamVoice(team(person("ana"), person("ben"), person("cal")), week, placeShifts(shifts, week, "Europe/London"));
    const sentences = (...changes: Change[]) =>
      together(real, changes, ({ shiftId }) => shiftId, ({ from, to }) => `${from} ${to}`).map((same) =>
        changeWords(real, same),
      );
    expect(
      sentences(change("mon", "ben"), change("tue", "cal"), change("wed", "ben"), change("late", "ben")),
    ).toEqual([
      "ben works Till on Monday and Wednesday, 9am to 5pm, instead of ana.",
      "cal works Till on Tuesday, 9am to 5pm, instead of ana.",
      "ben works Till on Thursday, 12pm to 8pm, instead of ana.",
    ]);
    // Two places on one shift are still two places.
    expect(together(real, ["mon", "tue", "also tue", "wed"], (id) => id, () => "")).toEqual([
      ["mon", "tue", "wed"],
      ["also tue"],
    ]);
    expect(changeWords(real, [change("deleted", "ben", null)])).toBe("ben works a shift that has gone.");
  });

  it("says who is out, and which empty shifts need someone", () => {
    const ana = { id: "a", staffId: "ana", range: range(9, 17) };
    const empty = (shiftId: Id, start: number) => ({ shiftId, skillIds: ["till"], range: range(start, start + 8) });
    const words = (out: (typeof ana)[], ...wanted: ReturnType<typeof empty>[]) =>
      needWords({ out, wanted }, (id) => id, [{ id: "till", name: "Till" }], "Europe/London");
    expect(words([ana])).toBe("ana can’t come in on Monday 4 January, 9am to 5pm.");
    expect(words([], empty("x", 33))).toBe("Till needs someone on Tuesday 5 January, 9am to 5pm.");
    expect(words([], empty("x", 33), empty("y", 33))).toBe("Till needs 2 people on Tuesday 5 January, 9am to 5pm.");
    expect(words([ana], empty("x", 33), empty("y", 57))).toBe(
      "ana can’t come in on Monday 4 January, 9am to 5pm. 2 empty shifts need someone.",
    );
  });

  it("remembers what a past repair was about", () => {
    const past = (out: { staffId: Id }[], ...shiftIds: Id[]) => ({
      ...{ id: "r", openedAt: 0, coveredAt: null, closedAt: 1 },
      out: out.map((absence) => ({ ...absence, range: range(9, 17) })),
      steps: shiftIds.length ? [{ kind: "wanted" as const, at: 0, staffId: null, shiftIds }] : [],
    });
    const nameOf = (id: Id | null) => String(id);
    expect(aboutWords(past([{ staffId: "ana" }, { staffId: "ana" }]), nameOf)).toBe("ana");
    expect(aboutWords(past([], "x"), nameOf)).toBe("1 empty shift");
    expect(aboutWords(past([{ staffId: "ana" }], "x", "y"), nameOf)).toBe("ana and 2 empty shifts");
  });

  it("knows which shifts someone is out for, even ones left empty", () => {
    const shift = (id: Id, staffId: Id | null, start: number) => ({ id, staffId, ...range(start, start + 8) });
    const shifts = [shift("on", "ana", 9), shift("left", null, 9), shift("never", null, 9), shift("covered", "ben", 9), shift("later", "ana", 33)];
    const ana = { id: "a", staffId: "ana", range: range(0, 24) };
    const left = ["left", "covered", "later"].map((shiftId) => ({ shiftId, staffId: "ana" }));
    expect(Object.fromEntries(whoIsOut(shifts, [ana], left))).toEqual({ on: [ana], left: [ana] });
    expect(whoIsOut(shifts, [], left).size).toBe(0);
  });

  it("remembers when someone came in after the rota had changed", () => {
    const step = (kind: "left_empty" | "back", ...shiftIds: Id[]) => ({ kind, at: 0, staffId: "ana", shiftIds });
    const past = (...steps: ReturnType<typeof step>[]) => ({ id: "r", openedAt: 0, coveredAt: null, closedAt: 1, out: [], steps });
    expect(resultWords(past(step("left_empty", "x", "y")))).toBe("2 shifts left empty");
    expect(resultWords(past(step("left_empty", "x", "y"), step("back", "x")))).toBe("1 shift left empty");
    expect(resultWords(past(step("left_empty", "x"), step("back", "x")))).toBe("Came in after all");
    expect(resultWords(past(step("back")))).toBe("Called off");
    expect(stepWords(step("back", "x"), past(), String)).toBe("ana could come in after all, and went back on 1 shift");
  });

  it("says who would come off a shift that nobody else takes", () => {
    const moves = { ...repair(change("mon", "ben")), uncoveredShiftIds: ["tue", "wed"] };
    // Tuesday was Ben's. Wednesday needed someone already.
    const givenUp = givenUpIn(moves, (id) => (id === "tue" ? "ben" : undefined));
    expect(givenUp).toEqual([{ shiftId: "tue", staffId: "ben" }]);
    expect(giveUpWords(voice, givenUp, moves.changes)).toEqual({
      title: `Take BEN off ${voice.shiftName("tue")}?`,
      lines: [
        `To cover ${voice.shiftName("mon")}, BEN comes off ${voice.shiftName("tue")}. Nobody can take that, so it would be empty.`,
      ],
    });
    expect(askFor(voice, moves.changes, moves.changes, "ben", givenUp)).toEqual([
      `Work ${voice.shiftName("mon")}.`,
      `They come off ${voice.shiftName("tue")}, and nobody takes it.`,
    ]);
    expect(askFor(voice, moves.changes, moves.changes, "ben")).toHaveLength(1);
  });

  it("says what a swap would be", () => {
    const swap = swapOf("mon", "ben", "tue");
    expect(tradesIn(repair(...swap))).toEqual([{ cover: swap[0], back: swap[1] }]);
    expect(swapWords(voice, repair(...swap))).toEqual({
      askedIds: ["ben"],
      name: "BEN",
      returning: ["ANA"],
      title: "BEN and ANA swap shifts.",
      lines: [`ANA takes their ${voice.shiftName("tue")}.`],
    });
    // With more to cover, it says which shift they're swapping, and who else is needed.
    expect(swapWords(voice, repair(change("wed", "cal"), ...swap)).lines).toEqual([
      `Covers ${voice.shiftName("mon")}.`,
      `ANA takes their ${voice.shiftName("tue")}.`,
      "Also needs CAL.",
    ]);
    // Two people who are each out for one shift can work each other's.
    expect(tradesIn(repair(change("mon", "ben"), change("tue", "ana", "ben")))).toHaveLength(1);
    // Covering for someone who covers for someone else isn't a swap.
    expect(tradesIn(repair({ ...change("mon", "ben"), givesUp: "tue" }, change("tue", "cal", "ben")))).toEqual([]);
    expect(askFor(voice, [swap[0]], swap, "ben")).toEqual([
      `Work ${voice.shiftName("mon")}.`,
      `ANA takes their ${voice.shiftName("tue")}.`,
    ]);
  });

  it("says why someone was picked, and why nobody can", () => {
    const reasons: Reason[] = [
      { staffId: "ben", code: "SKILL", values: { skillId: "Till" } },
      { staffId: "ben", code: "FREE", values: {} },
      { staffId: "ben", code: "REST", values: { minutes: 660 } },
      { staffId: "ben", code: "HOURS", values: { minutes: 480, max: 2400 } },
      { staffId: "ben", code: "HOURS", values: { minutes: 960, max: 2400 } },
    ];
    expect(whyThem(voice, reasons, "ben")).toBe(
      "Has Till. Free then. At least 11 hours’ rest either side. 16 of 40 hours that week.",
    );
    // Anything past a limit is said on its own, and only once.
    const past: Reason[] = [
      { staffId: "ben", code: "RIGHT_BEFORE", values: { shiftId: "mon", other: "tue" } },
      { staffId: "ben", code: "REST", values: { shiftId: "mon", minutes: 300 } },
      { staffId: "ben", code: "HOURS", values: { minutes: 2535, max: 2400 } },
    ];
    expect(limitWords(voice, past, "ben")).toEqual([
      `It’s right before their ${voice.shiftName("tue")}.`,
      "They’d only have 5 hours between shifts.",
      "It’s 2.3 hours over their 40 that week.",
    ]);
    expect(whyThem(voice, [reasons[0], ...past], "ben")).toBe("Has Till. Free then.");
    expect([limitWords(voice, reasons, "ben"), limitWords(voice, past, "cal")]).toEqual([[], []]);
    const blocker = (staffId: Id, rule: "REST" | "MISSING_SKILL" | "ALREADY_STARTED", shiftId = "mon") => ({
      staffId,
      rule,
      shiftId,
    });
    const blockers = [
      blocker("ben", "REST"),
      { ...blocker("cal", "MISSING_SKILL"), skillIds: ["Till"] },
      { ...blocker("eve", "MISSING_SKILL"), skillIds: ["Keys", "Till"] },
      blocker("dee", "REST"),
      blocker("ben", "ALREADY_STARTED", "tue"),
    ];
    expect(whyNobody(voice, blockers, "mon")).toEqual([
      { why: "Doesn’t have Till", names: ["CAL"] },
      { why: "Doesn’t have Keys or Till", names: ["EVE"] },
      { why: "Would get less than 10 hours’ rest", names: ["BEN", "DEE"] },
    ]);
    expect(whyNobody(voice, blockers, "tue")).toEqual([{ why: "The shift has already started", names: [] }]);
  });
});
