import type { Step } from "@/repair/saved";
import { addDays, dayAt, instantAt, mondayOf } from "@/rota/time";
import { inSkillOrder, type RotaShift } from "@/rota/week";
import type { Id } from "@/solver/types";
import type { Cafe, CafeRepair } from "./cafe";

/**
 * The made-up cafe that the demo starts with. The phone numbers are from a range that's kept for
 * fiction, and example.com belongs to nobody. tests/demo.test.ts checks what its tips promise.
 */

const ZONE = "Europe/London";
const [MON, TUE, WED, THU, FRI, SAT, SUN] = [0, 1, 2, 3, 4, 5, 6];

const skillNames = ["Keys", "Till", "Kitchen", "Baking"];

type Person = {
  name: string;
  skills: string;
  /** The most they can work in a week. */
  hours: number;
  phone?: string;
  email?: string;
  /** They haven't said it's OK to ask them about cover. */
  dontAsk?: boolean;
  /** The first and last day, counted from this week's Monday. Next week's Monday is 7. */
  away?: [from: number, to: number];
  hasLink?: boolean;
};
const people: Person[] = [
  { name: "Sam", skills: "Keys, Till", hours: 40, phone: "07700 900118", hasLink: true },
  { name: "Jo", skills: "Keys, Kitchen", hours: 40, phone: "07700 900142", away: [TUE, TUE] },
  { name: "Priya", skills: "Keys, Till", hours: 40, phone: "07700 900175", email: "priya@example.com" },
  { name: "Alex", skills: "Kitchen", hours: 35, phone: "07700 900203", away: [WED, WED] },
  { name: "Morgan", skills: "Kitchen, Till", hours: 35, phone: "07700 900231", email: "morgan@example.com", away: [21, 27] },
  { name: "Robin", skills: "Till", hours: 30, phone: "07700 900264", away: [7 + MON, 7 + WED], hasLink: true },
  { name: "Charlie", skills: "Till", hours: 30, phone: "07700 900367" },
  { name: "Taylor", skills: "Till", hours: 24, phone: "07700 900412", away: [SUN, SUN], dontAsk: true },
  { name: "Ash", skills: "Till, Baking", hours: 24, phone: "07700 900458", away: [MON, MON] },
  { name: "Lee", skills: "Till", hours: 16, phone: "07700 900486", away: [SAT, SAT], dontAsk: true },
  { name: "Dee", skills: "Kitchen", hours: 30, phone: "07700 900512" },
  { name: "Kai", skills: "Kitchen", hours: 30, phone: "07700 900527", away: [WED, WED], hasLink: true },
  { name: "Bea", skills: "Till", hours: 30, email: "bea@example.com" },
  { name: "Finn", skills: "Till", hours: 24, phone: "07700 900604", email: "finn@example.com" },
  { name: "Ivy", skills: "Till", hours: 24, phone: "07700 900619" },
  // Started today, so there's nothing about them yet.
  { name: "Max", skills: "", hours: 16, dontAsk: true },
];

/** When it starts and finishes, what it needs, and who is on it. Nobody is on it if that's missing. */
type Row = [day: number, from: number, to: number, needs: string, who?: string];

/** What most weeks look like. */
const usual: Row[] = [
  [MON, 7, 14, "Keys", "Sam"],
  [MON, 8, 15, "Kitchen", "Alex"],
  [MON, 10, 17, "Till", "Robin"],
  [MON, 10, 17, "Till", "Ivy"],
  [MON, 14, 21, "Keys", "Priya"],
  [MON, 15, 21, "Kitchen", "Dee"],
  [MON, 15, 21, "Till", "Bea"],
  [TUE, 7, 14, "Keys", "Sam"],
  [TUE, 8, 15, "Kitchen", "Alex"],
  [TUE, 10, 17, "Till", "Charlie"],
  [TUE, 14, 21, "Keys", "Priya"],
  [TUE, 15, 21, "Kitchen", "Kai"],
  [TUE, 15, 21, "Till", "Finn"],
  [WED, 7, 12, "Baking", "Ash"],
  [WED, 7, 14, "Keys", "Sam"],
  [WED, 8, 15, "Kitchen", "Jo"],
  [WED, 10, 17, "Till", "Morgan"],
  [WED, 10, 17, "Till", "Finn"],
  [WED, 14, 21, "Keys", "Priya"],
  [WED, 15, 21, "Kitchen", "Dee"],
  [WED, 15, 21, "Till", "Ivy"],
  [THU, 7, 14, "Keys", "Sam"],
  [THU, 8, 15, "Kitchen", "Morgan"],
  [THU, 10, 17, "Till", "Taylor"],
  [THU, 14, 21, "Keys", "Jo"],
  [THU, 15, 21, "Kitchen", "Kai"],
  [THU, 15, 21, "Till", "Bea"],
  [FRI, 7, 14, "Keys", "Priya"],
  [FRI, 8, 15, "Kitchen", "Alex"],
  [FRI, 10, 17, "Till", "Ash"],
  [FRI, 10, 17, "Till", "Bea"],
  [FRI, 14, 21, "Keys, Till", "Sam"],
  [FRI, 14, 21, "Keys, Till", "Finn"],
  [FRI, 15, 21, "Kitchen", "Dee"],
  [SAT, 7, 12, "Baking", "Ash"],
  [SAT, 7, 14, "Keys", "Jo"],
  [SAT, 8, 15, "Kitchen", "Alex"],
  [SAT, 9, 16, "Till", "Robin"],
  [SAT, 11, 18, "Till", "Taylor"],
  [SAT, 14, 21, "Keys, Till", "Priya"],
  [SAT, 14, 21, "Keys, Till", "Ivy"],
  [SAT, 15, 21, "Kitchen", "Kai"],
  [SUN, 8, 15, "Keys", "Jo"],
  [SUN, 9, 15, "Kitchen", "Morgan"],
  [SUN, 10, 17, "Till", "Lee"],
  [SUN, 15, 21, "Kitchen", "Dee"],
  [SUN, 15, 21, "Till", "Bea"],
];

/** Next week isn't finished, so there are a few things wrong with it. Anything after that is empty. */
const nextWeek: Row[] = [
  ...usual.filter(
    ([day, from, , , who]) =>
      !(day === THU && who === "Taylor") &&
      !(day === FRI && who === "Ash") &&
      !(day === FRI && from === 14 && who === "Sam") &&
      !(day === SUN && from === 15),
  ),
  [THU, 10, 17, "Till", "Ivy"],
  [FRI, 10, 17, "Till"],
  [FRI, 14, 21, "Keys, Till", "Jo"],
];

/** Each time someone couldn't come in before now, and how it went. Every other week went as usual. */
type Past = {
  weeksAgo: number;
  day: number;
  /** When they rang, in hours after that day started. Before 0 is the evening before. */
  at: number;
  /** How many minutes it took to sort out. */
  took: number;
  out: string;
  noAnswer?: string[];
  no?: string[];
  /** Who took whose shift that day. Without any, it was left empty. */
  covers?: [from: string, to: string][];
  /** They could come in after all. */
  cameIn?: boolean;
};
const history: Past[] = [
  { weeksAgo: 12, day: TUE, at: 7.25, took: 9, out: "Finn", covers: [["Finn", "Morgan"]] },
  { weeksAgo: 11, day: SAT, at: 8, took: 22, out: "Taylor", noAnswer: ["Morgan"], covers: [["Taylor", "Charlie"]] },
  { weeksAgo: 10, day: MON, at: 6.5, took: 6, out: "Dee", covers: [["Dee", "Kai"]] },
  { weeksAgo: 9, day: SUN, at: 8.25, took: 48, out: "Lee", no: ["Robin", "Charlie"], noAnswer: ["Ash"] },
  { weeksAgo: 8, day: WED, at: 6.2, took: 34, out: "Sam", covers: [["Sam", "Jo"], ["Jo", "Alex"]] },
  { weeksAgo: 7, day: FRI, at: -4.5, took: 14, out: "Ash", covers: [["Ash", "Charlie"]] },
  { weeksAgo: 6, day: FRI, at: 7, took: 12, out: "Alex", cameIn: true },
  { weeksAgo: 5, day: THU, at: 9, took: 17, out: "Bea", no: ["Ash"], covers: [["Bea", "Robin"]] },
  { weeksAgo: 4, day: SAT, at: 6.75, took: 11, out: "Robin", covers: [["Robin", "Morgan"]] },
  { weeksAgo: 3, day: TUE, at: 8, took: 5, out: "Charlie", covers: [["Charlie", "Robin"]] },
  { weeksAgo: 3, day: SUN, at: -3, took: 26, out: "Morgan", no: ["Alex"], covers: [["Morgan", "Kai"]] },
  { weeksAgo: 2, day: WED, at: 7.5, took: 19, out: "Finn", noAnswer: ["Charlie"], covers: [["Finn", "Robin"]] },
  { weeksAgo: 1, day: MON, at: -2, took: 7, out: "Priya", covers: [["Priya", "Jo"]] },
  { weeksAgo: 1, day: FRI, at: 6.9, took: 4, out: "Ash", covers: [["Ash", "Charlie"]] },
];

/** Everything about the cafe, at 6am on the Monday of whichever week it is now. */
export function freshCafe(madeAt: number): Cafe {
  const thisWeek = mondayOf(dayAt(madeAt, ZONE));
  const time = (day: number, hours: number) => instantAt(addDays(thisWeek, day), hours * 60, ZONE);
  // Always the same, in the order things are made, so the same rota always gets the same repairs.
  let made = 0;
  const newId = (): Id => `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`;

  const skills = skillNames.map((name) => ({ id: newId(), name }));
  const skillsIn = (names: string) => skills.flatMap(({ id, name }) => (names.split(", ").includes(name) ? id : []));
  const staff: Cafe["staff"] = people.map(({ name, skills, hours, phone, email, dontAsk, hasLink }) => ({
    id: newId(),
    name,
    phone: phone ?? null,
    email: email ?? null,
    agreedAt: dontAsk ? null : time(-100, 12),
    maxWeekMinutes: hours * 60,
    skillIds: skillsIn(skills),
    link: hasLink ? { token: newId(), madeAt: time(-30, 12) } : null,
    active: true,
  }));
  const idOf = (name?: string) => staff.find((person) => person.name === name)?.id ?? null;

  const shifts: RotaShift[] = [];
  const addWeek = (weeksAhead: number, rows: Row[]) =>
    shifts.push(
      ...rows.map(([day, from, to, needs, who]) => ({
        id: newId(),
        week: addDays(thisWeek, weeksAhead * 7),
        skillIds: inSkillOrder(skillsIn(needs)),
        staffId: idOf(who),
        start: time(weeksAhead * 7 + day, from),
        end: time(weeksAhead * 7 + day, to),
      })),
    );
  for (let weeksAgo = 13; weeksAgo >= 0; weeksAgo--) addWeek(-weeksAgo, usual);
  addWeek(1, nextWeek);

  const repairs = history.map((past): CafeRepair => {
    const { weeksAgo, day, at, took, out, noAnswer = [], no = [], covers = [], cameIn = false } = past;
    const start = time(day - weeksAgo * 7, 0);
    const [openedAt, closedAt] = [at, at + took / 60].map((hours) => start + Math.round(hours * 60) * 60_000);
    const own = (name: string) =>
      shifts.find(({ staffId, start: from }) => staffId === idOf(name) && from > start && from < start + 24 * 60 * 60_000)!;
    const shift = own(out);
    const taken = covers.map(([from, to]) => ({ shift: own(from), staffId: idOf(to)! }));
    const calls = [
      ...noAnswer.map((name) => ({ kind: "no_answer" as const, staffId: idOf(name), shiftIds: [shift.id] })),
      ...no.map((name) => ({ kind: "no" as const, staffId: idOf(name), shiftIds: [shift.id] })),
      ...taken.map(({ shift, staffId }) => ({ kind: "yes" as const, staffId, shiftIds: [shift.id] })),
    ];
    const end: Omit<Step, "at">[] = cameIn
      ? [{ kind: "back", staffId: shift.staffId, shiftIds: [] }]
      : [
          { kind: "repair_applied", staffId: null, shiftIds: [] },
          ...taken.map(({ shift, staffId }) => ({ kind: "cover_applied" as const, staffId, shiftIds: [shift.id] })),
          ...(covers.length ? [] : [{ kind: "left_empty" as const, staffId: shift.staffId, shiftIds: [shift.id] }]),
        ];
    const repair: CafeRepair = {
      id: newId(),
      openedAt,
      coveredAt: covers.length ? closedAt : null,
      closedAt,
      out: [
        { id: newId(), staffId: shift.staffId!, range: { start: shift.start, end: shift.end }, cancelled: cameIn },
      ],
      wanted: [],
      answers: [],
      steps: [
        { kind: "out", at: openedAt, staffId: shift.staffId, shiftIds: [shift.id] },
        // The calls were spread out evenly.
        ...calls.map((call, i) => ({ ...call, at: openedAt + ((closedAt - openedAt) * (i + 1)) / (calls.length + 1) })),
        ...end.map((step) => ({ ...step, at: closedAt })),
      ],
      appliedId: cameIn ? null : newId(),
    };
    if (!cameIn) shift.staffId = null;
    for (const { shift, staffId } of taken) shift.staffId = staffId;
    return repair;
  });

  return {
    madeAt,
    at: time(0, 6),
    team: {
      id: newId(),
      name: "Juniper Cafe",
      timezone: ZONE,
      min_rest_minutes: 11 * 60,
      max_week_minutes: 40 * 60,
      staff_weeks_ahead: 1,
    },
    you: "nadia",
    managers: [
      { user_id: "nadia", name: "Nadia", email: "nadia@example.com" },
      { user_id: "ravi", name: "Ravi", email: "ravi@example.com" },
    ],
    invites: [{ id: newId(), created_by: "ravi", expires_at: new Date(time(5, 9)).toISOString() }],
    skills,
    staff,
    away: people.flatMap(({ name, away }) =>
      away ? { id: newId(), staffId: idOf(name)!, start: time(away[0], 0), end: time(away[1] + 1, 0) } : [],
    ),
    hours: [MON, TUE, WED, THU, FRI, SAT, SUN].map((day) => ({
      weekday: day + 1,
      opens: day === SUN ? "08:00" : "07:00",
      closes: "21:00",
    })),
    versions: Object.fromEntries(shifts.map(({ week }) => [week, 1])),
    shifts,
    repairs,
    closedTips: [],
  };
}
