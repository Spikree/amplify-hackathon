import { askedAbout, callList, chosenRepair, readyToApply, type Arranging } from "@/repair/calls";
import type { Reply } from "@/repair/saved";
import type { StressResult } from "@/solver/stress";
import type { Plan } from "@/solver/plan";
import { hasStarted, overlaps } from "@/solver/rules";
import type { Assignment, Id, Range, SolveInput } from "@/solver/types";
import { dayOf, dayRange, MIN_REST_MINUTES, shifts, team, usualRota } from "./data";

/** The demo's in-memory rota. Everything here is pure, so undo is just the previous value. */
export type Absence = { staffId: Id; range: Range };

export type LogEntry = { at: number } & (
  | { kind: "out"; staffId: Id }
  | { kind: Reply; staffId: Id }
  | { kind: "volunteer_on" | "volunteer_off"; staffId: Id; day: number }
  | { kind: "promises_dropped" }
  | { kind: "applied"; people: number; uncovered: number; took: number }
);

export type Incident = Arranging & {
  openedAt: number;
  absences: Absence[];
  saidNo: Id[];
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

export function solverInput(session: Session, now: number): SolveInput {
  const { saidNo = [], noAnswer = [], agreed = [], absences = [] } = session.incident ?? {};
  return {
    now,
    minRestMinutes: MIN_REST_MINUTES,
    staff: team.map((person) => ({
      ...person,
      recentCovers: session.covers[person.id],
      volunteerWindows: session.volunteerDays[person.id].map(dayRange),
    })),
    shifts,
    assignments: session.assignments,
    absences: [...session.absences, ...absences],
    wantedShiftIds: [],
    excludedStaffIds: saidNo,
    lastResortIds: noAnswer,
    lockedChanges: agreed,
    maxChainLength: 3,
    timeLimitMs: 10_000,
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
      swaps: [],
      direct: [],
    },
  },
});

/** Who to call, soonest shift first. */
export const callsFor = (incident: Incident) => callList(incident, (id) => shiftById(id).start);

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

/** Who would come off a shift if it's left open. It's nobody if they're out. */
export const comesOff = (session: Session, shiftId: Id) =>
  session.assignments.find(
    (assignment) =>
      assignment.shiftId === shiftId && shiftsLeft(session, assignment.staffId, 0).includes(shiftById(shiftId)),
  )?.staffId;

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
        // Someone who is out then can't keep a promise to cover.
        agreed: base.agreed.filter(({ shiftId, to }) =>
          action.absences.every(({ staffId, range }) => staffId !== to || !overlaps(range, shiftById(shiftId))),
        ),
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
      const call = callsFor(incident).find((call) => call.staffId === staffId);
      if (!call) return session;
      // They keep anything else they said yes to before.
      const asked = askedAbout(call);
      const others = incident.agreed.filter(
        ({ shiftId, to }) => to !== staffId || !asked.some((change) => change.shiftId === shiftId),
      );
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
