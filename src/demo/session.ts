import type { StressResult } from "@/solver/stress";
import type { Plan, PlanRequest } from "@/solver/plan";
import { hasStarted, overlaps } from "@/solver/rules";
import type { Assignment, Change, Id, Range, Repair } from "@/solver/types";
import { dayOf, dayRange, shifts, team, usualRota } from "./data";

/** The demo's in-memory rota. Everything here is pure, so undo is just the previous value. */
export type Absence = { staffId: Id; range: Range };
export type Reply = "yes" | "no" | "no_answer";

export type LogEntry = { at: number } & (
  | { kind: "out"; staffId: Id }
  | { kind: Reply; staffId: Id }
  | { kind: "volunteer_on" | "volunteer_off"; staffId: Id; day: number }
  | { kind: "promises_dropped" }
  | { kind: "applied"; people: number; uncovered: number; took: number }
);

export type Incident = {
  openedAt: number;
  absences: Absence[];
  saidNo: Id[];
  noAnswer: Id[];
  agreed: Change[];
  /** Missing until the solver has answered for the first time. */
  plan?: Plan;
  planning: boolean;
  /** There is a repair to use, and the solver is still checking for a better one. */
  refining?: boolean;
  chosen: number;
};

export type Session = {
  assignments: Assignment[];
  /** Absences from repairs that have been applied. */
  absences: Absence[];
  volunteerDays: Record<Id, number[]>;
  covers: Record<Id, number>;
  incident?: Incident;
  log: LogEntry[];
};

export type History = { now: Session; past: Session[] };

export type Action =
  | { type: "out"; at: number; absences: Absence[] }
  | { type: "planned"; plan: Plan; refining?: boolean }
  | { type: "choose"; index: number }
  | { type: "reply"; at: number; staffId: Id; reply: Reply }
  | { type: "drop_promises"; at: number }
  | { type: "apply"; at: number }
  | { type: "volunteer"; at: number; staffId: Id; day: number }
  | { type: "undo" }
  | { type: "reset" };

export const shiftById = (id: Id) => shifts.find((shift) => shift.id === id)!;
export const personById = (id: Id) => team.find((person) => person.id === id)!;

export const freshHistory = (): History => ({
  past: [],
  now: {
    assignments: usualRota,
    absences: [],
    volunteerDays: Object.fromEntries(
      team.map(({ id, volunteerWindows }) => [id, volunteerWindows.map(({ start }) => dayOf(start))]),
    ),
    covers: Object.fromEntries(team.map(({ id, recentCovers }) => [id, recentCovers])),
    log: [],
  },
});

export function planRequest(session: Session, now: number): PlanRequest {
  const { saidNo = [], noAnswer = [], agreed = [], absences = [] } = session.incident ?? {};
  return {
    noAnswerIds: noAnswer,
    input: {
      now,
      minRestMinutes: 11 * 60,
      staff: team.map((person) => ({
        ...person,
        recentCovers: session.covers[person.id],
        volunteerWindows: session.volunteerDays[person.id].map(dayRange),
      })),
      shifts,
      assignments: session.assignments,
      absences: [...session.absences, ...absences],
      excludedStaffIds: saidNo,
      lockedChanges: agreed,
      maxChainLength: 3,
      timeLimitMs: 10_000,
    },
  };
}

/** One stress test case, set up as if it had happened. It's a copy, so the real rota is safe. */
export const playCase = (session: Session, { case: test, repair, blockers }: StressResult): Session => ({
  ...session,
  incident: {
    openedAt: test.absence.start,
    absences: [{ staffId: test.staffId, range: test.absence }],
    saidNo: [],
    noAnswer: [],
    agreed: [],
    planning: false,
    chosen: 0,
    plan: {
      result: { best: repair, alternatives: [], provenBest: true, blockers, lockedConflict: false },
      tryAgainIds: [],
    },
  },
});

const sameChange = (a: Change) => (b: Change) => a.shiftId === b.shiftId && a.to === b.to;

/** The repairs on offer. Anything already agreed stays in all of them. */
export function optionsFor({ plan, agreed }: Incident): Repair[] {
  if (!plan) return [];
  const [best, ...others] = [plan.result.best, ...plan.result.alternatives];
  return [
    best,
    ...others.filter(({ changes }) => agreed.every((change) => changes.some(sameChange(change)))),
  ];
}
export const chosenRepair = (incident: Incident): Repair | undefined =>
  optionsFor(incident)[incident.chosen];

export type Call = { staffId: Id; changes: Change[]; reply?: "yes"; tryAgain: boolean };

/** Who to ring, soonest shift first. */
export function callList(incident: Incident): Call[] {
  const changes = [...(chosenRepair(incident)?.changes ?? [])].sort(
    (a, b) => shiftById(a.shiftId).start - shiftById(b.shiftId).start,
  );
  return [...new Set(changes.map(({ to }) => to))].map((staffId) => {
    const own = changes.filter(({ to }) => to === staffId);
    return {
      staffId,
      changes: own,
      reply: own.every((change) => incident.agreed.some(sameChange(change))) ? "yes" : undefined,
      tryAgain: incident.noAnswer.includes(staffId),
    };
  });
}

/** The rota changes only once everyone in the repair has said yes. */
export const readyToApply = (incident: Incident) =>
  !incident.planning &&
  !incident.plan?.result.lockedConflict &&
  chosenRepair(incident) !== undefined &&
  callList(incident).every(({ reply }) => reply === "yes");

/** Shifts someone is still down to work, soonest first. */
export const shiftsLeft = (session: Session, staffId: Id, now: number) =>
  session.assignments
    .filter((assignment) => assignment.staffId === staffId)
    .map(({ shiftId }) => shiftById(shiftId))
    .filter(
      (shift) =>
        !hasStarted(shift, now) &&
        ![...session.absences, ...(session.incident?.absences ?? [])].some(
          (absence) => absence.staffId === staffId && overlaps(absence.range, shift),
        ),
    )
    .sort((a, b) => a.start - b.start);

const without = <T>(list: T[], item: T) => list.filter((other) => other !== item);

function next(session: Session, action: Exclude<Action, { type: "undo" | "reset" }>): Session {
  const { incident } = session;
  const log = (entry: LogEntry) => [...session.log, entry];

  if (action.type === "out") {
    const base = incident ?? {
      openedAt: action.at,
      absences: [],
      saidNo: [],
      noAnswer: [],
      agreed: [],
      chosen: 0,
    };
    const people = [...new Set(action.absences.map(({ staffId }) => staffId))];
    return {
      ...session,
      incident: {
        ...base,
        absences: [...base.absences, ...action.absences],
        // Someone who is now out can't keep a promise to cover.
        agreed: base.agreed.filter(({ to }) => !people.includes(to)),
        planning: true,
        chosen: 0,
      },
      log: [
        ...session.log,
        ...people.map((staffId): LogEntry => ({ at: action.at, kind: "out", staffId })),
      ],
    };
  }

  if (action.type === "volunteer") {
    const days = session.volunteerDays[action.staffId];
    const on = !days.includes(action.day);
    return {
      ...session,
      volunteerDays: {
        ...session.volunteerDays,
        [action.staffId]: on ? [...days, action.day] : without(days, action.day),
      },
      incident: incident && { ...incident, planning: true, chosen: 0 },
      log: log({
        at: action.at,
        kind: on ? "volunteer_on" : "volunteer_off",
        staffId: action.staffId,
        day: action.day,
      }),
    };
  }

  if (!incident) return session;

  switch (action.type) {
    case "planned":
      return {
        ...session,
        incident: {
          ...incident,
          plan: action.plan,
          planning: false,
          refining: action.refining,
          chosen: 0,
        },
      };
    case "choose":
      return { ...session, incident: { ...incident, chosen: action.index } };
    case "drop_promises":
      return {
        ...session,
        incident: { ...incident, agreed: [], planning: true, chosen: 0 },
        log: log({ at: action.at, kind: "promises_dropped" }),
      };
    case "reply": {
      const { staffId, reply } = action;
      const others = incident.agreed.filter(({ to }) => to !== staffId);
      const asked = chosenRepair(incident)?.changes.filter(({ to }) => to === staffId) ?? [];
      return {
        ...session,
        incident: {
          ...incident,
          agreed: reply === "yes" ? [...others, ...asked] : others,
          saidNo: reply === "no" ? [...without(incident.saidNo, staffId), staffId] : incident.saidNo,
          noAnswer:
            reply === "no_answer"
              ? [...without(incident.noAnswer, staffId), staffId]
              : without(incident.noAnswer, staffId),
          // A yes keeps the repair as it is. Anything else needs a new one.
          planning: reply !== "yes",
          chosen: reply === "yes" ? incident.chosen : 0,
        },
        log: log({ at: action.at, kind: reply, staffId }),
      };
    }
    case "apply": {
      const repair = chosenRepair(incident);
      if (!repair || !readyToApply(incident)) return session;
      const changed = new Map(repair.changes.map(({ shiftId, to }) => [shiftId, to]));
      const covers = { ...session.covers };
      for (const id of new Set(changed.values())) covers[id]++;
      return {
        ...session,
        assignments: session.assignments
          .filter(({ shiftId }) => !repair.uncoveredShiftIds.includes(shiftId))
          .map(({ shiftId, staffId }) => ({ shiftId, staffId: changed.get(shiftId) ?? staffId })),
        absences: [...session.absences, ...incident.absences],
        covers,
        incident: undefined,
        log: log({
          at: action.at,
          kind: "applied",
          people: repair.score.peopleChanged,
          uncovered: repair.uncoveredShiftIds.length,
          took: action.at - incident.openedAt,
        }),
      };
    }
  }
}

/** Once the manager acts on a repair, a later answer mustn't change it. */
const settle = (session: Session): Session =>
  session.incident?.refining
    ? { ...session, incident: { ...session.incident, refining: false } }
    : session;

export function reducer(history: History, action: Action): History {
  if (action.type === "reset") return freshHistory();
  if (action.type === "undo") {
    const previous = history.past.at(-1);
    return previous ? { now: previous, past: history.past.slice(0, -1) } : history;
  }
  const now = next(history.now, action);
  if (now === history.now) return history;
  // Only things the manager did can be undone, not the solver answering or a look at an option.
  if (action.type === "planned") return { now, past: history.past };
  if (action.type === "choose") return { now: settle(now), past: history.past };
  return { now: settle(now), past: [...history.past, settle(history.now)] };
}
