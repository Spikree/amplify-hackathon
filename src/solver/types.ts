export type Id = string;
/** Epoch milliseconds. Ranges are [start, end). */
export type Range = { start: number; end: number };

export type Staff = {
  id: Id;
  name: string;
  skillIds: Id[];
  maxWeekMinutes: number;
  recentCovers: number;
  unavailable: Range[];
  volunteerWindows: Range[];
};

/** One person's place on a shift. */
export type Shift = Range & {
  id: Id;
  /** Whoever takes it needs at least one of these. */
  skillIds: Id[];
  /** And all of these, because nobody else on the shift brings them. */
  mustHave?: Id[];
  /** The Monday of the shift's week in the team's time zone. */
  weekKey: string;
};

export type Assignment = { shiftId: Id; staffId: Id };
export type Change = {
  shiftId: Id;
  from: Id | null;
  to: Id;
  /** A shift of their own that they come off in return. */
  givesUp?: Id;
  /** It's over their weekly hours or leaves them less rest. The manager chose that, and they know. */
  overLimits?: boolean;
};

export type SolveInput = {
  now: number;
  minRestMinutes: number;
  staff: Staff[];
  /** Include shifts around the edges of the week, so rest is checked correctly. */
  shifts: Shift[];
  assignments: Assignment[];
  absences: { staffId: Id; range: Range }[];
  /** Shifts that were empty already and need someone too. */
  wantedShiftIds: Id[];
  /** People who said no in this incident. They keep any shift they said yes to before that. */
  excludedStaffIds: Id[];
  /** People who only get a shift when nobody else can take it. */
  lastResortIds: Id[];
  /** Changes people have already agreed to, each with the shift they'd give up for it. */
  lockedChanges: Change[];
  maxChainLength: number;
  timeLimitMs: number;
};

export type RuleCode =
  | "MISSING_SKILL"
  | "OVERLAP"
  | "REST"
  | "MAX_HOURS"
  | "UNAVAILABLE"
  | "ABSENT"
  | "EXCLUDED"
  /** They agreed to come off it in return for another. */
  | "GIVEN_UP"
  | "ALREADY_STARTED";

export type Score = {
  uncovered: number;
  /** Shifts given to people who are a last resort. */
  lastResorts: number;
  peopleChanged: number;
  nonVolunteers: number;
  recentCovers: number;
  minutesMoved: number;
};

export type ReasonCode = "SKILL" | "VOLUNTEERED" | "FREE" | "SWAP" | "REST" | "RIGHT_BEFORE" | "RIGHT_AFTER" | "HOURS";
export type Reason = { staffId: Id; code: ReasonCode; values: Record<string, string | number> };

export type Repair = {
  changes: Change[];
  uncoveredShiftIds: Id[];
  score: Score;
  reasons: Reason[];
};

export type Blocker = {
  shiftId: Id;
  staffId: Id;
  rule: RuleCode;
  /** The skills they're missing, if that's why. */
  skillIds?: Id[];
};

export type SolveResult = {
  best: Repair;
  /** At most 2. */
  alternatives: Repair[];
  /** False if the time limit was hit. */
  provenBest: boolean;
  blockers: Blocker[];
  /** No repair keeps every locked change. Ask the manager before dropping one. */
  lockedConflict: boolean;
};
