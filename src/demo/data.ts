import type { Id, Range, Shift, Staff } from "@/solver/types";

/**
 * One made-up cafe and one fixed week, so the demo never goes out of date.
 * Early January is on GMT, so UK time and UTC are the same all week.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK_START = Date.UTC(2027, 0, 4);
export const WEEK_KEY = "2027-01-04";
export const MIN_REST_MINUTES = 11 * 60;

/** The demo opens at 6am on Monday, just before the first shift. */
export const DEMO_START = WEEK_START + 6 * HOUR;

export const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const dayRange = (day: number): Range => ({
  start: WEEK_START + day * DAY,
  end: WEEK_START + (day + 1) * DAY,
});
export const weekRange: Range = { start: WEEK_START, end: WEEK_START + 7 * DAY };
export const dayOf = (time: number) => Math.floor((time - WEEK_START) / DAY);

export const skills: Record<Id, string> = { keys: "Keys", till: "Till", kitchen: "Kitchen" };

const span = (day: number, from: number, to: number): Range => ({
  start: WEEK_START + day * DAY + from * HOUR,
  end: WEEK_START + day * DAY + to * HOUR,
});

export type DemoStaff = Staff & { phone: string };

const staff = (
  name: string,
  skillIds: Id[],
  hours: number,
  phone: string,
  more: Partial<Staff> = {},
): DemoStaff => ({
  id: name.toLowerCase(),
  name,
  skillIds,
  maxWeekMinutes: hours * 60,
  recentCovers: 0,
  unavailable: [],
  volunteerWindows: [],
  phone,
  ...more,
});

const [MON, TUE, WED, THU, FRI, SAT, SUN] = days.map((_, day) => day);

export const team: DemoStaff[] = [
  staff("Sam", ["keys", "till"], 40, "07700 900118"),
  staff("Jo", ["keys", "kitchen"], 40, "07700 900142", { unavailable: [dayRange(TUE)] }),
  staff("Priya", ["keys", "till"], 40, "07700 900175", { recentCovers: 1 }),
  staff("Alex", ["kitchen"], 35, "07700 900203", { unavailable: [dayRange(WED)] }),
  staff("Morgan", ["kitchen", "till"], 35, "07700 900231"),
  staff("Robin", ["till"], 30, "07700 900264", { recentCovers: 2 }),
  staff("Charlie", ["till"], 30, "07700 900367", {
    recentCovers: 1,
    volunteerWindows: [dayRange(THU)],
  }),
  staff("Taylor", ["till"], 24, "07700 900412", { unavailable: [dayRange(SUN)] }),
  staff("Ash", ["till"], 24, "07700 900458", { unavailable: [dayRange(MON)] }),
  staff("Lee", ["till"], 16, "07700 900486", { unavailable: [dayRange(SAT)] }),
  staff("Dee", ["kitchen"], 30, "07700 900512"),
  staff("Kai", ["kitchen"], 30, "07700 900527", { unavailable: [dayRange(WED)] }),
  staff("Bea", ["till"], 30, "07700 900588"),
  staff("Finn", ["till"], 24, "07700 900604"),
  staff("Ivy", ["till"], 24, "07700 900619"),
];

type Row = [day: number, from: number, to: number, skill: Id, who: string];
const rows: Row[] = [
  [MON, 7, 14, "keys", "sam"],
  [MON, 8, 15, "kitchen", "alex"],
  [MON, 10, 17, "till", "robin"],
  [MON, 14, 21, "keys", "priya"],
  [TUE, 7, 14, "keys", "sam"],
  [TUE, 8, 15, "kitchen", "alex"],
  [TUE, 10, 17, "till", "charlie"],
  [TUE, 14, 21, "keys", "priya"],
  [WED, 7, 14, "keys", "sam"],
  [WED, 8, 15, "kitchen", "jo"],
  [WED, 10, 17, "till", "morgan"],
  [WED, 14, 21, "keys", "priya"],
  [THU, 7, 14, "keys", "sam"],
  [THU, 8, 15, "kitchen", "morgan"],
  [THU, 10, 17, "till", "taylor"],
  [THU, 14, 21, "keys", "jo"],
  [FRI, 7, 14, "keys", "priya"],
  [FRI, 8, 15, "kitchen", "alex"],
  [FRI, 10, 17, "till", "ash"],
  [FRI, 14, 21, "keys", "sam"],
  [SAT, 7, 14, "keys", "jo"],
  [SAT, 8, 15, "kitchen", "alex"],
  [SAT, 9, 16, "till", "robin"],
  [SAT, 11, 18, "till", "taylor"],
  [SAT, 14, 21, "keys", "priya"],
  [SUN, 8, 15, "keys", "jo"],
  [SUN, 9, 15, "kitchen", "morgan"],
  [SUN, 10, 17, "till", "lee"],
  [MON, 15, 21, "kitchen", "dee"],
  [TUE, 15, 21, "kitchen", "kai"],
  [WED, 15, 21, "kitchen", "dee"],
  [THU, 15, 21, "kitchen", "kai"],
  [FRI, 15, 21, "kitchen", "dee"],
  [SAT, 15, 21, "kitchen", "kai"],
  [SUN, 15, 21, "kitchen", "dee"],
  [MON, 15, 21, "till", "bea"],
  [TUE, 15, 21, "till", "finn"],
  [WED, 15, 21, "till", "ivy"],
  [THU, 15, 21, "till", "bea"],
  [FRI, 15, 21, "till", "finn"],
  [SAT, 15, 21, "till", "ivy"],
  [SUN, 15, 21, "till", "bea"],
  [MON, 10, 17, "till", "ivy"],
  [WED, 10, 17, "till", "finn"],
  [FRI, 10, 17, "till", "bea"],
];

/** Several people can work the same hours. Each of them gets a shift of their own. */
export const shifts: Shift[] = rows.map(([day, from, to, skillId], i) => {
  const same = rows
    .slice(0, i)
    .filter((row) => row[0] === day && row[1] === from && row[3] === skillId).length;
  return {
    id: `${days[day].slice(0, 3).toLowerCase()}-${String(from).padStart(2, "0")}-${skillId}${same ? `-${same + 1}` : ""}`,
    ...span(day, from, to),
    skillIds: [skillId],
    weekKey: WEEK_KEY,
  };
});

/** In the demo, every shift needs just one skill. */
export const skillOf = ({ skillIds }: Shift) => skillIds[0];

export const usualRota = rows.map(([, , , , staffId], i) => ({ shiftId: shifts[i].id, staffId }));

/** Absences worth trying. The tests check that each one still shows what it promises. */
export const examples = [
  { label: "Alex’s out on Monday", shows: "One person covers", staffId: "alex", day: MON },
  { label: "Sam’s out on Wednesday", shows: "Three people swap", staffId: "sam", day: WED },
  { label: "Taylor’s out on Thursday", shows: "A volunteer steps in", staffId: "taylor", day: THU },
  { label: "Sam’s out on Tuesday", shows: "Nobody can cover", staffId: "sam", day: TUE },
];
