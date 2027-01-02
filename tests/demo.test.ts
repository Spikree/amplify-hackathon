import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cafe } from "@/demo/cafe";
import { freshCafe } from "@/demo/freshCafe";
import { getMyShifts, getOpenRepair, getPastRepairs, getRota, getTeam } from "@/demo/read";
import { markOut, saveAnswer } from "@/demo/repairs";
import { savePerson, saveTeam } from "@/demo/team";
import { solverInput } from "@/repair/saved";
import { aboutWords, namesOf, resultWords, stepWords, teamVoice } from "@/repair/team";
import { inputFor, testsFor, trainingFor, weakSpots, weekToTest } from "@/repair/weakSpots";
import { rotaTeam } from "@/rota/page";
import { addDays, DAY, dayAt, mondayOf } from "@/rota/time";
import { findProblems, placeShifts } from "@/rota/week";
import { plan } from "@/solver/plan";
import { resultOf, solveCase } from "@/solver/stress";
import { noClock } from "./helpers";

const DAYS = DAY * 60_000;
const today = Date.UTC(2027, 0, 2, 13);
const [MON, , WED] = [0, 1, 2];

/** A week of the rota, as the page would show it. */
function rotaOf(cafe: Cafe, weeksAhead = 0) {
  const team = rotaTeam(getTeam(cafe, cafe.at));
  const week = addDays(mondayOf(dayAt(cafe.at, team.zone)), weeksAhead * 7);
  const { shifts } = getRota(cafe, week);
  return { team, week, shifts, now: cafe.at, placed: placeShifts(shifts, week, team.zone) };
}
const problemsIn = (cafe: Cafe, weeksAhead = 0) => {
  const { placed: shifts, ...rota } = rotaOf(cafe, weeksAhead);
  // For a week that's over, it's what the line above the rota said before it started.
  return findProblems({ ...rota, shifts, now: weeksAhead < 0 ? 0 : rota.now }).map(({ text }) => text);
};

/** Who would be rung about whoever is out, and how many shifts would still be empty. */
function toCall(cafe: Cafe) {
  const { team, shifts, now } = rotaOf(cafe);
  const { result } = plan(solverInput({ team, shifts, repair: getOpenRepair(cafe, now)!, now }), noClock);
  return { calls: result.best.changes.map(({ to }) => namesOf(team.staff)(to)).sort(), empty: result.best.uncoveredShiftIds.length };
}
function someoneIsOut(cafe: Cafe, name: string, day: number) {
  const { week, placed } = rotaOf(cafe);
  const staffId = cafe.staff.find((person) => person.name === name)!.id;
  const shift = placed.find((shift) => shift.week === week && shift.day === day && shift.staffId === staffId)!;
  markOut(cafe, cafe.at, { staffId, shiftId: shift.id, length: "shift" });
  return toCall(cafe);
}

/** What "Find weak spots" would show. */
function findWeakSpots(cafe: Cafe) {
  const { placed, ...shown } = rotaOf(cafe);
  const rota = weekToTest({ ...shown, covers: {} });
  const tests = testsFor(rota);
  const results = tests.map((test) => resultOf(test, rota.shifts, solveCase(inputFor(rota, test), noClock)));
  const spots = weakSpots(results, rota, teamVoice(rota.team, rota.week, placed));
  const named = ({ skills, staff }: Cafe) => (id: string) => [...skills, ...staff].find((item) => item.id === id)!.name;
  return {
    tests: tests.length,
    spots: spots.map(({ title }) => title),
    training: trainingFor(rota, spots).map(({ skillId, staffIds, clears }) => ({
      skill: named(cafe)(skillId),
      who: staffIds.map(named(cafe)),
      clears,
    })),
  };
}

describe("the made-up cafe", () => {
  it("is ready this week and unfinished next week, whenever it's opened", () => {
    // Two years of Saturdays, so the clocks change four times.
    for (let weeks = 0; weeks < 105; weeks++) {
      const cafe = freshCafe(today + weeks * 7 * DAYS);
      const opened = new Date(cafe.madeAt).toDateString();
      expect(problemsIn(cafe), opened).toEqual([]);
      expect(problemsIn(cafe, 1), opened).toEqual([
        "Nobody is working from 5pm to 9pm on Sunday",
        "Till on Friday, 10am to 5pm, needs someone",
        "Robin is away on Monday, but is on Till from 10am to 5pm",
        "Jo only has 10 hours’ rest before Saturday at 7am",
        "Ivy has 27 hours this week, over their limit of 24",
      ]);
      expect(rotaOf(cafe, 2).placed.filter(({ week }) => week === rotaOf(cafe, 2).week)).toEqual([]);
    }
  });

  it("has a past that kept to the rules, apart from one shift that was left empty", () => {
    for (let months = 0; months < 24; months += 3) {
      const cafe = freshCafe(today + months * 30 * DAYS);
      for (let weeksAgo = 1; weeksAgo <= 13; weeksAgo++)
        expect(problemsIn(cafe, -weeksAgo), `${weeksAgo} weeks before ${new Date(cafe.madeAt).toDateString()}`).toEqual(
          weeksAgo === 9 ? ["Till on Sunday, 10am to 5pm, needs someone"] : [],
        );
    }
  });

  it("is always Monday at 6am when it starts, before anyone is at work", () => {
    for (const [opened, monday] of [
      ["2027-01-04T00:00:00Z", "2027-01-04T06:00:00Z"],
      ["2027-01-10T23:59:00Z", "2027-01-04T06:00:00Z"],
      // Britain's clocks are an hour ahead, so it's already Monday there.
      ["2027-06-13T23:30:00Z", "2027-06-14T05:00:00Z"],
    ]) {
      const cafe = freshCafe(Date.parse(opened));
      expect(new Date(cafe.at).toISOString()).toBe(monday.replace("Z", ".000Z"));
      const first = Math.min(...rotaOf(cafe).placed.filter(({ day }) => day === MON).map(({ start }) => start));
      expect(first).toBeGreaterThan(cafe.at);
    }
  });

  it("has nobody's real number or address, and gives everything its own id", () => {
    const { staff, managers, skills, shifts, repairs, away } = freshCafe(today);
    const names = staff.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    const phones = staff.flatMap(({ phone }) => phone ?? []);
    expect(new Set(phones).size).toBe(phones.length);
    for (const phone of phones) expect(phone).toMatch(/^07700 900\d{3}$/);
    for (const { email } of [...staff, ...managers]) expect(email ?? "@example.com").toMatch(/@example\.com$/);
    const all = [...staff, ...skills, ...shifts, ...repairs, ...away, ...repairs.flatMap(({ out }) => out)];
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
  });

  it("looks back on every time someone couldn't come in", () => {
    const cafe = freshCafe(today);
    const nameOf = namesOf(rotaOf(cafe).team.staff);
    const past = getPastRepairs(cafe);
    expect(past).toHaveLength(14);
    const words = past.map(
      (repair) => `${aboutWords(repair, nameOf)}: ${repair.steps.map((step) => stepWords(step, repair, nameOf)).join(", ")}. ${resultWords(repair)}`,
    );
    expect(words[0]).toBe(
      "Ash: Ash was marked as out, Charlie said yes to 1 shift, The rota was changed, Charlie took 1 shift. Covered in 4 minutes",
    );
    expect(words).toContain(
      "Sam: Sam was marked as out, Jo said yes to 1 shift, Alex said yes to 1 shift, The rota was changed, Jo took 1 shift, Alex took 1 shift. Covered in 34 minutes",
    );
    expect(words).toContain(
      "Lee: Lee was marked as out, Ash didn’t answer, Robin said no, Charlie said no, The rota was changed, 1 shift left empty. 1 shift left empty",
    );
    expect(words).toContain("Alex: Alex was marked as out, Alex could come in after all. Called off");
    // Whoever covered is on the rota, and whoever was out isn't.
    for (const { steps } of past)
      for (const { kind, staffId, shiftIds } of steps)
        if (kind === "cover_applied")
          expect(cafe.shifts.find(({ id }) => id === shiftIds[0])).toMatchObject({ staffId });
  });

  it("has staff links that show something", () => {
    const cafe = freshCafe(today);
    const links = cafe.staff.flatMap(({ name, link }) => (link ? { name, ...link } : []));
    expect(links.map(({ name }) => name)).toEqual(["Sam", "Robin", "Kai"]);
    for (const { name, token } of links) {
      const shown = getMyShifts(cafe, cafe.at, token);
      expect(shown).toMatchObject({ ok: true, name, team: "Juniper Cafe", weeks: [{ planned: true }, { planned: true }] });
      expect(shown.ok && shown.weeks[0].shifts.length).toBeGreaterThan(1);
    }
  });
});

describe("what the demo's tips promise", () => {
  it("has people who are quick and harder to cover", () => {
    expect(someoneIsOut(freshCafe(today), "Sam", MON).empty).toBe(0);
    expect(someoneIsOut(freshCafe(today), "Alex", MON)).toEqual({ calls: ["Jo"], empty: 0 });
    expect(someoneIsOut(freshCafe(today), "Sam", WED)).toEqual({ calls: ["Charlie", "Jo", "Morgan"], empty: 0 });
  });

  it("finds another way after a no", () => {
    const cafe = freshCafe(today);
    someoneIsOut(cafe, "Alex", MON);
    const { id: incidentId, out } = getOpenRepair(cafe, cafe.at)!;
    const shiftId = cafe.shifts.find(({ staffId, start }) => staffId === out[0].staffId && start === out[0].range.start)!.id;
    const jo = cafe.staff.find(({ name }) => name === "Jo")!.id;
    saveAnswer(cafe, cafe.at, { incidentId, staffId: jo, asked: [{ shiftId }], reply: "no" });
    const { calls, empty } = toCall(cafe);
    expect(calls).not.toContain("Jo");
    expect(empty).toBe(0);
  });

  it("has weak spots, and the home page counts them", () => {
    const { tests, spots, training } = findWeakSpots(freshCafe(today));
    expect([tests, spots.length]).toEqual([47, 15]);
    expect(spots.slice(0, 2)).toEqual([
      "Keys on Tuesday, 7am to 2pm, has no backup",
      "Keys on Tuesday, 2pm to 9pm, has no backup",
    ]);
    expect(training[0]).toEqual({ skill: "Keys", who: ["Charlie", "Robin"], clears: 9 });
  });

  it("has a skill that only Ash has, until someone else gets it", () => {
    const cafe = freshCafe(today);
    const baking = cafe.skills.find(({ name }) => name === "Baking")!;
    const bakers = () => cafe.staff.filter(({ skillIds }) => skillIds.includes(baking.id)).map(({ name }) => name);
    expect(bakers()).toEqual(["Ash"]);
    const before = findWeakSpots(cafe).spots.filter((title) => title.startsWith("Baking"));
    expect(before).toEqual([
      "Baking on Wednesday, 7am to 12pm, has no backup",
      "Baking on Saturday, 7am to 12pm, has no backup",
    ]);
    const { id, name, phone, email, skillIds } = cafe.staff.find(({ name }) => name === "Charlie")!;
    savePerson(cafe, cafe.at, {
      ...{ id, name, phone: phone ?? "", email: email ?? "", agreed: true, weekHours: 30 },
      skillIds: [...skillIds, baking.id],
    });
    expect(findWeakSpots(cafe).spots.filter((title) => title.startsWith("Baking"))).toEqual([]);
  });

  it("warns about this week with 14 hours of rest", () => {
    const cafe = freshCafe(today);
    saveTeam(cafe, cafe.at, { name: cafe.team.name, timezone: cafe.team.timezone, restHours: 14, weekHours: 40 });
    expect(problemsIn(cafe)).toEqual([
      "Finn only has 13 hours’ rest before Wednesday at 10am",
      "Bea only has 13 hours’ rest before Friday at 10am",
    ]);
  });
});

describe("keeping the cafe in the browser", () => {
  /** What one browser has saved. Every tab shares it. */
  let saved: Map<string, string>;
  /** Each tab loads the page for itself. */
  async function openTab() {
    vi.resetModules();
    return import("@/demo/store");
  }
  const skillsIn = ({ look }: Awaited<ReturnType<typeof openTab>>) => look().cafe.skills.map(({ name }) => name);

  beforeEach(() => {
    saved = new Map();
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
    });
    vi.useFakeTimers({ now: today, toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps changes after a reload, until it's reset", async () => {
    const first = await openTab();
    expect(await first.actions.addSkill("  Barista ")).toEqual({ ok: true });
    await first.closeTip("rota");
    const second = await openTab();
    expect(skillsIn(second)).toEqual(["Keys", "Till", "Kitchen", "Baking", "Barista"]);
    expect(second.look().cafe.closedTips).toEqual(["rota"]);
    second.reset();
    const third = await openTab();
    expect(skillsIn(third)).toEqual(["Keys", "Till", "Kitchen", "Baking"]);
    expect(third.look().cafe.closedTips).toEqual([]);
  });

  it("leaves nothing behind when a change is refused", async () => {
    const { actions, look } = await openTab();
    const before = structuredClone(look().cafe);
    const [sam, jo] = before.staff;
    const monday = before.shifts.filter(({ week }) => week === mondayOf(dayAt(before.at, before.team.timezone)));
    const [open] = monday;
    // Sam can't work twice at once, and that's only found after the shift has been added.
    const place = { id: crypto.randomUUID(), skillIds: open.skillIds, staffId: sam.id, day: 0, from: 480, to: 900 };
    const changes = [{ before: null, after: place }];
    expect(await actions.changeShifts({ week: open.week, changes })).toEqual({
      ok: false,
      message: "Sam is already working at that time on Monday.",
    });
    expect(look().cafe).toEqual(before);
    const free = [{ before: null, after: { ...place, staffId: jo.id } }];
    expect(await actions.changeShifts({ week: open.week, changes: free })).toEqual({ ok: true });
    expect(look().cafe.shifts).toHaveLength(before.shifts.length + 1);
  });

  it("shows what another tab changes", async () => {
    const [first, second] = [await openTab(), await openTab()];
    const seen = vi.fn();
    const stop = second.subscribe(seen);
    const before = second.look();
    await first.actions.addSkill("Barista");
    expect(second.look()).toBe(before);
    // The browser tells every other tab.
    window.dispatchEvent(Object.assign(new Event("storage"), { key: "something else" }));
    expect(seen).not.toHaveBeenCalled();
    window.dispatchEvent(Object.assign(new Event("storage"), { key: "covered demo" }));
    expect(seen).toHaveBeenCalledOnce();
    expect(skillsIn(second)).toContain("Barista");
    stop();
    window.dispatchEvent(Object.assign(new Event("storage"), { key: null }));
    expect(seen).toHaveBeenCalledOnce();
  });

  it("still works if the browser won't keep anything", async () => {
    const refuse = () => {
      throw new DOMException("Storage is off", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse });
    const tab = await openTab();
    expect(await tab.actions.addSkill("Barista")).toEqual({ ok: true });
    expect(skillsIn(tab)).toContain("Barista");
    expect(skillsIn(await openTab())).not.toContain("Barista");
  });

  it("starts again from something it can't read", async () => {
    await (await openTab()).actions.addSkill("Barista");
    const [[key, text]] = saved;
    for (const broken of [text.slice(0, 500), JSON.stringify({ shape: 0, cafe: {} }), "null", ""]) {
      saved.set(key, broken);
      const tab = await openTab();
      expect(skillsIn(tab)).toEqual(["Keys", "Till", "Kitchen", "Baking"]);
      expect(await tab.actions.addSkill("Barista")).toEqual({ ok: true });
    }
  });

  it("lets no time pass while it's closed", async () => {
    const minutes = (count: number) => vi.setSystemTime(Date.now() + count * 60_000);
    const first = await openTab();
    const start = first.look().now;
    expect(new Date(start).toISOString()).toBe("2026-12-28T06:00:00.000Z");
    minutes(10);
    // The page only moves on when something happens, but the clock is always right.
    expect([first.look().now, first.now()]).toEqual([start, start + 10 * 60_000]);
    await first.actions.addSkill("Barista");
    expect(first.look().now).toBe(start + 10 * 60_000);
    minutes(3 * DAY);
    const second = await openTab();
    expect(second.now()).toBe(start + 10 * 60_000);
    minutes(5);
    expect(second.now()).toBe(start + 15 * 60_000);
  });
});
