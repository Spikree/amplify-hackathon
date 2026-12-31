import { describe, expect, it } from "vitest";
import { dayRange, DEMO_START, examples, shifts, team, usualRota } from "@/demo/data";
import {
  callsFor,
  freshHistory,
  reducer,
  solverInput,
  type Action,
  type History,
} from "@/demo/session";
import { chosenRepair, optionsFor, readyToApply } from "@/repair/calls";
import { plan } from "@/solver/plan";
import { rotaWarnings } from "@/solver/rules";
import { noClock } from "./helpers";

/** Runs actions the way the page does, solving whenever a new repair is needed. */
function play(history: History, ...actions: Action[]) {
  for (const action of actions) {
    history = reducer(history, action);
    if (history.now.incident?.planning)
      history = reducer(history, {
        type: "planned",
        plan: plan(solverInput(history.now, DEMO_START), noClock),
      });
  }
  return history;
}
const out = (staffId: string, day: number): Action => ({
  type: "out",
  at: DEMO_START,
  absences: [{ staffId, range: dayRange(day) }],
});
const reply = (staffId: string, answer: "yes" | "no" | "no_answer"): Action => ({
  type: "reply",
  at: DEMO_START,
  staffId,
  reply: answer,
});
const best = (history: History) => history.now.incident!.plan!.result.best;
const example = (index: number) => play(freshHistory(), out(examples[index].staffId, examples[index].day));

describe("demo week", () => {
  it("keeps checking for a better repair only until the manager acts", () => {
    const { plan: found } = example(0).now.incident!;
    const early = reducer(example(0), { type: "planned", plan: found!, refining: true });
    expect(early.now.incident!.refining).toBe(true);
    const acted = reducer(early, reply(found!.result.best.changes[0].to, "yes"));
    expect(acted.now.incident!.refining).toBe(false);
    expect(reducer(acted, { type: "undo" }).now.incident!.refining).toBe(false);
  });

  it("starts without breaking any rule", () => {
    expect(rotaWarnings(solverInput(freshHistory().now, DEMO_START))).toEqual([]);
  });
  it("gives every shift its own ID and a real person", () => {
    expect(new Set(shifts.map(({ id }) => id)).size).toBe(shifts.length);
    expect(usualRota.every(({ staffId }) => team.some(({ id }) => id === staffId))).toBe(true);
  });
  it("has an absence one person can cover", () => {
    expect(best(example(0)).score).toMatchObject({ uncovered: 0, peopleChanged: 1 });
  });
  it("has an absence that needs three people", () => {
    const { score, changes } = best(example(1));
    expect(score).toMatchObject({ uncovered: 0, peopleChanged: 3 });
    expect(changes.map(({ from }) => from).sort()).toEqual(["jo", "morgan", "sam"]);
  });
  it("picks a volunteer over someone equally good", () => {
    const { result } = example(2).now.incident!.plan!;
    expect(result.best.score).toMatchObject({ peopleChanged: 1, nonVolunteers: 0 });
    expect(result.alternatives[0].score).toMatchObject({ peopleChanged: 1, nonVolunteers: 1 });
  });
  it("has an absence nobody can cover, and says why for everyone", () => {
    const { result } = example(3).now.incident!.plan!;
    expect(result.best.uncoveredShiftIds).toEqual(["tue-07-keys"]);
    expect(result.blockers).toHaveLength(team.length);
  });
});

describe("calling people", () => {
  it("changes the rota only when everyone has said yes", () => {
    let history = play(example(1), { type: "apply", at: DEMO_START });
    const rota = history.now.assignments;
    const people = callsFor(history.now.incident!).map(({ staffId }) => staffId);
    expect(people).toEqual(["jo", "morgan", "ash"]);
    history = play(history, reply("jo", "yes"), reply("morgan", "yes"));
    expect(readyToApply(history.now.incident!)).toBe(false);
    expect(play(history, { type: "apply", at: DEMO_START }).now.assignments).toBe(rota);
    history = play(history, reply("ash", "yes"), { type: "apply", at: DEMO_START + 90_000 });
    const owner = Object.fromEntries(history.now.assignments.map((a) => [a.shiftId, a.staffId]));
    expect(owner).toMatchObject({ "wed-07-keys": "jo", "wed-08-kitchen": "morgan", "wed-10-till": "ash" });
    expect(history.now.log.at(-1)).toMatchObject({ kind: "applied", took: 90_000 });
    expect(rotaWarnings(solverInput(history.now, DEMO_START))).toEqual([]);
  });

  it("works around a no, and keeps what others agreed", () => {
    const history = play(example(1), reply("jo", "yes"), reply("ash", "no"));
    const calls = callsFor(history.now.incident!);
    expect(calls.find(({ staffId }) => staffId === "jo")?.toAsk).toEqual([]);
    expect(calls.map(({ staffId }) => staffId)).not.toContain("ash");
  });

  it("sticks with the repair that was chosen, whoever says yes first", () => {
    for (const { staffId, day } of examples) {
      const found = play(freshHistory(), out(staffId, day));
      for (const { repair, index } of optionsFor(found.now.incident!))
        for (const { to } of repair.changes) {
          const { incident } = play(found, { type: "choose", index }, reply(to, "yes")).now;
          expect(chosenRepair(incident!)).toBe(repair);
          // The other ways that are left all keep that promise.
          for (const other of optionsFor(incident!))
            expect(other.repair.changes).toEqual(expect.arrayContaining(incident!.agreed));
        }
    }
  });

  it("never holds a no against anyone next time", () => {
    const first = play(example(0), reply("jo", "no"));
    const second = callsFor(first.now.incident!)[0].staffId;
    expect(second).not.toBe("jo");
    const later = play(first, reply(second, "yes"), { type: "apply", at: DEMO_START }, out("robin", 0));
    expect(later.now.incident!.saidNo).toEqual([]);
    expect(later.now.covers.jo).toBe(0);
  });

  it("undoes one step at a time, back to the start", () => {
    let history = play(example(0), reply("jo", "no"));
    history = play(history, { type: "undo" });
    expect(history.now.incident!.saidNo).toEqual([]);
    expect(play(history, { type: "undo" }).now).toEqual(freshHistory().now);
  });
});
