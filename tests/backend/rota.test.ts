import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as actions from "@/lib/rota";
import { addSkill, createTeam, removePerson, removeSkill, savePerson, saveTeam } from "@/lib/team";
import { asPlace, removeAll, undoOf, writeShift, type Change, type Place } from "@/rota/edit";
import { addDays, DAY, mondayOf, dayAt, minutesOf, wall } from "@/rota/time";
import { placeShifts } from "@/rota/week";
import { closeDb, inTransaction } from "@/server/db";
import { getRota } from "@/server/rota";
import { getTeam, type Team } from "@/server/team";
import { as, at, newManager, type Jar } from "./fakeNext";

vi.mock("next/headers", () => import("./fakeNext"));
vi.mock("next/cache", () => import("./fakeNext"));

const details = { name: "Corner Cafe", timezone: "Europe/London", restHours: 11, weekHours: 48 };
const somebody = { phone: "", email: "", agreed: false, weekHours: 40, skillIds: [] };
const thisWeek = mondayOf(dayAt(Date.now(), "Europe/London"));
/** Every test plans its own week, so they can't get in each other's way. */
const weeks = Array.from({ length: 40 }, (_, index) => addDays(thisWeek, 7 * (index + 2)));
const freshWeek = () => weeks.splice(0, 3)[1];

/** The next week that ends with the clocks going forward: the last Sunday in March. */
const springWeek = [0, 1]
  .map((years) => `${Number(thisWeek.slice(0, 4)) + years}-03-31`)
  .map((lastDay) => mondayOf(addDays(lastDay, -6)))
  .find((monday) => monday >= thisWeek)!;

let alex: Jar, priya: Jar, sam: Jar;
let mine: Record<"till" | "keys" | "ana" | "ben" | "cal", string>;
let theirs: Record<"till" | "ana", string>;
/** A team of its own for the tests that need certain dates. */
let clocks: typeof mine;
const madeTeams: string[] = [];
const team = async () => (await getTeam()) as Team;

async function start(jar: Jar, skills: string[], staff: string[]) {
  as(jar);
  expect(await createTeam(details)).toEqual({ ok: true });
  for (const name of skills) await addSkill(name);
  for (const name of staff) await savePerson({ ...somebody, name });
  const made = await team();
  madeTeams.push(made.id);
  return Object.fromEntries([
    ...made.skills.map(({ id, name }) => [name.toLowerCase(), id]),
    ...made.staff.map(({ id, display_name }) => [display_name.toLowerCase(), id]),
  ]);
}

beforeAll(async () => {
  [alex, priya, sam] = await Promise.all(["Alex", "Priya", "Sam"].map(newManager));
  mine = (await start(alex, ["Till", "Keys"], ["Ana", "Ben", "Cal"])) as typeof mine;
  theirs = (await start(priya, ["Till"], ["Ana"])) as typeof theirs;
  clocks = (await start(sam, ["Till", "Keys"], ["Ana", "Ben", "Cal"])) as typeof mine;
});
beforeEach(() => as(alex));
afterAll(async () => {
  await inTransaction(async (db) => {
    await db.query("delete from rota_weeks where team_id = any($1)", [madeTeams]);
    await db.query("delete from teams where id = any($1)", [madeTeams]);
  });
  await closeDb();
});

type Form = {
  week: string;
  /** Every place on the shift being changed. Left out for a new one. */
  ids?: string[];
  days: number[];
  skillIds: string[];
  start: string;
  end: string;
  staffIds: string[];
  empty: number;
};
const day = (week: string, over: Partial<Form> = {}): Form => ({
  week,
  days: [0],
  skillIds: [mine.till],
  start: "09:00",
  end: "17:00",
  staffIds: [mine.ana],
  empty: 0,
  ...over,
});
const placesIn = async (week: string): Promise<Place[]> =>
  placeShifts((await getRota(week)).shifts, week, "Europe/London")
    .filter((shift) => shift.week === week)
    .map(asPlace);
/** Saves what the side panel's form would. */
async function saveShift({ week, ids = [], start, end, ...rest }: Form) {
  const places = ids.length ? (await placesIn(week)).filter(({ id }) => ids.includes(id)) : [];
  const from = minutesOf(start);
  const to = minutesOf(end) + (minutesOf(end) > from ? 0 : DAY);
  return actions.changeShifts({ week, changes: writeShift({ places, from, to, ...rest }) });
}
/** One new place, for tests that don't care what it is. */
const added = (over: Partial<Record<keyof Place, unknown>> = {}): Change => ({
  before: null,
  after: { id: crypto.randomUUID(), skillIds: [mine.till], staffId: null, day: 0, from: 540, to: 1020, ...over } as Place,
});
/** This week's shifts in a short form, in order. */
async function shown(week: string, ids = mine) {
  const names = Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name]));
  return (await getRota(week)).shifts
    .filter((shift) => shift.week === week)
    .map(({ start, end, staffId, skillIds }) =>
      [new Date(wall(start, "Europe/London")).toISOString().slice(0, 16), (end - start) / 3_600_000, skillIds.map((id) => names[id]).sort().join("+"), staffId && names[staffId]].join(" "),
    )
    .sort();
}
const version = async (week: string) => {
  const { rows } = await inTransaction((db) =>
    db.query("select version from rota_weeks where team_id = $1 and week_start = $2", [madeTeams[0], week]),
  );
  return rows[0]?.version ?? null;
};
const ok = { ok: true };
const no = { ok: false };

test("adds shifts for several days and people at once, with places to fill later", async () => {
  const week = freshWeek();
  expect(await saveShift(day(week, { days: [0, 1], staffIds: [mine.ana, mine.ben], empty: 1 }))).toEqual(ok);
  const rota = await getRota(week);
  expect(rota.shifts).toHaveLength(6);
  expect(rota.shifts.filter(({ staffId }) => !staffId)).toHaveLength(2);
  expect(await version(week)).toBe(1);
  expect(await saveShift(day(week, { days: [2] }))).toEqual(ok);
  expect(await version(week)).toBe(2);
});

test("a shift that ends by its start time runs into the next day", async () => {
  as(sam);
  const week = addDays(springWeek, -14);
  const on = (over: Partial<Form>) => saveShift(day(week, { skillIds: [clocks.till], ...over }));
  await on({ days: [6], start: "22:00", end: "06:00", staffIds: [clocks.ana] });
  await on({ days: [5], start: "18:00", end: "00:00", staffIds: [clocks.ben] });
  expect(await shown(week, clocks)).toEqual([
    `${addDays(week, 5)}T18:00 6 till ben`,
    `${addDays(week, 6)}T22:00 8 till ana`,
  ]);
});

test("keeps clock times when the clocks change", async () => {
  as(sam);
  const on = (over: Partial<Form>) => saveShift(day(springWeek, { skillIds: [clocks.till], ...over }));
  await on({ days: [4, 6], staffIds: [clocks.ana] });
  await on({ days: [5], start: "22:00", end: "06:00", staffIds: [clocks.ben] });
  const expected = (week: string, night: number) => [
    `${addDays(week, 4)}T09:00 8 till ana`,
    `${addDays(week, 5)}T22:00 ${night} till ben`,
    `${addDays(week, 6)}T09:00 8 till ana`,
  ];
  expect(await shown(springWeek, clocks)).toEqual(expected(springWeek, 7));
  const next = addDays(springWeek, 7);
  expect(await actions.copyLastWeek(next)).toEqual({ ok: true, shifts: 3, empty: 0 });
  expect(await shown(next, clocks)).toEqual(expected(next, 8));
  // 1am to 2am doesn't happen that night.
  expect(await on({ days: [6], start: "01:15", end: "02:10", staffIds: [clocks.cal] })).toMatchObject({
    message: expect.stringContaining("clocks change"),
  });
});

test("changes a whole shift, and keeps each person's place", async () => {
  const week = freshWeek();
  await saveShift(day(week, { staffIds: [mine.ana, mine.ben], empty: 1 }));
  const before = (await getRota(week)).shifts;
  const place = (of: typeof before, staffId: string | null) => of.find((shift) => shift.staffId === staffId)!.id;
  const change = day(week, {
    ids: before.map(({ id }) => id),
    days: [3],
    start: "10:00",
    skillIds: [mine.keys],
    staffIds: [mine.ben, mine.cal],
  });
  const old = await placesIn(week);
  expect(await saveShift(change)).toEqual(ok);
  const after = (await getRota(week)).shifts;
  expect(after).toHaveLength(2);
  expect(place(after, mine.ben)).toBe(place(before, mine.ben));
  expect(before.map(({ id }) => id)).toContain(place(after, mine.cal));
  expect((await shown(week)).map((text) => text.slice(11))).toEqual(
    expect.arrayContaining([expect.stringMatching(/7 keys ben$/), expect.stringMatching(/7 keys cal$/)]),
  );
  // An old copy of the page can't change or remove what isn't like that any more.
  const stale = { message: expect.stringContaining("changed somewhere else") };
  expect(await actions.changeShifts({ week, changes: removeAll(old) })).toMatchObject(stale);
  for (const over of [{ from: 545 }, { to: 1025 }, { day: 2 }, { staffId: null }, { staffId: mine.ana }, { skillIds: [mine.till] }]) {
    const [place] = await placesIn(week);
    expect(await actions.changeShifts({ week, changes: removeAll([{ ...place, ...over }]) })).toMatchObject(stale);
  }
  const removal = removeAll(await placesIn(week));
  expect(await actions.changeShifts({ week: addDays(week, 7), changes: removal })).toMatchObject(stale);
  expect(await actions.changeShifts({ week, changes: removal })).toEqual(ok);
  expect(await placesIn(week)).toEqual([]);
  expect(await actions.changeShifts({ week, changes: removal })).toMatchObject(stale);
  // Undoing brings back the same places.
  expect(await actions.changeShifts({ week, changes: undoOf(removal) })).toEqual(ok);
  expect(removeAll(await placesIn(week))).toEqual(expect.arrayContaining(removal));
});

test("saves every skill a shift needs, in one order", async () => {
  const week = freshWeek();
  await addSkill("Bar");
  const bar = (await team()).skills.find(({ name }) => name === "Bar")!.id;
  expect(await saveShift(day(week, { skillIds: [mine.till, mine.keys, mine.till], staffIds: [mine.ana, mine.ben] }))).toEqual(ok);
  const both = [mine.till, mine.keys].sort();
  const saved = await placesIn(week);
  expect(saved.map(({ skillIds }) => skillIds)).toEqual([both, both]);
  // An old copy of the page with other skills can't change it.
  for (const skillIds of [[mine.till], [mine.keys], [...both, bar]])
    expect(await actions.changeShifts({ week, changes: removeAll([{ ...saved[0], skillIds }]) })).toMatchObject(no);
  // Whatever order they come in, they're the same shift.
  const ids = saved.map(({ id }) => id);
  const change = async (...skillIds: string[]) => {
    const places = await placesIn(week);
    const changes = places.map((before) => ({ before: { ...before, skillIds: before.skillIds.toReversed() }, after: { ...before, skillIds } }));
    expect(await actions.changeShifts({ week, changes })).toEqual(ok);
    return (await placesIn(week)).map(({ skillIds }) => skillIds);
  };
  expect(await change(bar, mine.till, mine.keys)).toEqual(Array(2).fill([...both, bar].sort()));
  expect(await change(bar)).toEqual([[bar], [bar]]);
  expect(await change(mine.till, bar)).toEqual(Array(2).fill([mine.till, bar].sort()));
  expect((await placesIn(week)).map(({ id }) => id).sort()).toEqual(ids.sort());
  // Copying last week brings them along, and a skill can't be removed while either week needs it.
  expect(await actions.copyLastWeek(addDays(week, 7))).toMatchObject({ ok: true, shifts: 2 });
  expect((await placesIn(addDays(week, 7))).map(({ skillIds }) => skillIds)).toEqual(Array(2).fill([mine.till, bar].sort()));
  expect(await actions.changeShifts({ week, changes: removeAll(await placesIn(week)) })).toEqual(ok);
  expect(await removeSkill(bar)).toMatchObject({ message: expect.stringContaining("still need") });
  const next = addDays(week, 7);
  expect(await actions.changeShifts({ week: next, changes: removeAll(await placesIn(next)) })).toEqual(ok);
  expect(await removeSkill(bar)).toEqual(ok);
});

test("makes several changes at once, or none of them", async () => {
  const week = freshWeek();
  await saveShift(day(week, { staffIds: [mine.ana, mine.ben] }));
  const places = await placesIn(week);
  const [ana, ben] = [mine.ana, mine.ben].map((id) => places.find(({ staffId }) => staffId === id)!);
  // Ana and Ben swap with each other, and Cal goes on somewhere new.
  const swap: Change[] = [
    { before: ana, after: { ...ana, staffId: mine.ben, day: 1 } },
    { before: ben, after: { ...ben, staffId: mine.ana } },
    added({ staffId: mine.cal, day: 3, skillIds: [mine.keys] }),
  ];
  const twice = [...swap, added({ staffId: mine.cal, day: 3, from: 960, to: 1200 })];
  expect(await actions.changeShifts({ week, changes: twice })).toMatchObject({
    message: "Cal is already working at that time on Thursday.",
  });
  expect(await placesIn(week)).toEqual(places);
  expect(await actions.changeShifts({ week, changes: swap })).toEqual(ok);
  expect((await shown(week)).map((text) => text.slice(8))).toEqual([
    `${addDays(week, 0).slice(8)}T09:00 8 till ana`,
    `${addDays(week, 1).slice(8)}T09:00 8 till ben`,
    `${addDays(week, 3).slice(8)}T09:00 8 keys cal`,
  ].sort());
  expect(await version(week)).toBe(2);
  // A place's id can't be used twice.
  expect(await actions.changeShifts({ week, changes: [added({ id: ana.id, day: 5 })] })).toMatchObject(no);
  expect(await actions.changeShifts({ week, changes: undoOf(swap) })).toEqual(ok);
  expect(await placesIn(week)).toEqual(expect.arrayContaining(places));
});

test("someone who has left can stay on a shift that moves, but not go on another", async () => {
  as(sam);
  const week = thisWeek;
  await savePerson({ ...somebody, name: "Eve" });
  const eve = (await team()).staff.find(({ display_name }) => display_name === "Eve")!.id;
  // Monday has gone, or is today. Either way, it's in a week that can still change.
  const early = added({ skillIds: [clocks.till], staffId: eve, from: 0, to: 15 });
  expect(await actions.changeShifts({ week, changes: [early] })).toEqual(ok);
  await inTransaction((db) => db.query("update staff set active = false where id = $1", [eve]));
  const later = { ...early.after!, from: 15, to: 30 };
  expect(await actions.changeShifts({ week, changes: [{ before: early.after, after: later }] })).toEqual(ok);
  expect(await actions.changeShifts({ week, changes: [{ ...added({ skillIds: [clocks.till], staffId: eve, day: 1 }) }] })).toMatchObject(no);
  expect(await actions.changeShifts({ week, changes: removeAll([later]) })).toEqual(ok);
});

test("never books someone twice, and saves nothing when it refuses", async () => {
  const week = freshWeek();
  await saveShift(day(week));
  const before = await shown(week);
  const twice = { message: "Ana is already working at that time on Monday." };
  expect(await saveShift(day(week, { days: [0, 2], start: "16:00", end: "20:00" }))).toMatchObject(twice);
  expect(await saveShift(day(week, { days: [2], start: "20:00", end: "19:00", staffIds: [mine.ben] }))).toEqual(ok);
  expect(await saveShift(day(week, { days: [3], start: "18:00", end: "22:00", staffIds: [mine.ben] }))).toMatchObject(no);
  expect((await shown(week)).filter((text) => text.endsWith("ana"))).toEqual(before);
  expect(await version(week)).toBe(2);
  // Straight after the other shift is fine. Breaking a rest rule only gets a warning.
  expect(await saveShift(day(week, { start: "17:00", end: "20:00", skillIds: [mine.keys] }))).toEqual(ok);
});

test("copies last week once, and leaves a gap where someone can't work", async () => {
  const week = freshWeek();
  const next = addDays(week, 7);
  expect(await actions.copyLastWeek(next)).toMatchObject({ message: expect.stringContaining("nothing") });
  await savePerson({ ...somebody, name: "Dev" });
  const dev = (await team()).staff.find(({ display_name }) => display_name === "Dev")!.id;
  await saveShift(day(week, { staffIds: [mine.ana, mine.ben, dev] }));
  // Ben is away on Monday, and Dev leaves.
  expect(await actions.addTimeAway({ staffId: mine.ben, from: next, to: next })).toEqual({ ok: true, shifts: 0 });
  const [first, second] = await Promise.all([
    at(alex, () => actions.copyLastWeek(next)),
    at(alex, () => actions.copyLastWeek(next)),
  ]);
  expect([first, second].filter((result) => result.ok)).toEqual([{ ok: true, shifts: 3, empty: 1 }]);
  expect(await removePerson(dev)).toEqual(ok);
  const copied = (await getRota(next)).shifts.filter((shift) => shift.week === next);
  expect(copied.map(({ staffId }) => staffId).filter(Boolean)).toEqual([mine.ana]);
  expect(copied).toHaveLength(3);
  // Dev's upcoming shifts are free again, in both weeks.
  expect((await getRota(week)).shifts.filter((shift) => shift.week === week && !shift.staffId)).toHaveLength(1);
  expect(await version(week)).toBe(2);
});

test("time away covers whole days, and says if they're on the rota", async () => {
  const week = freshWeek();
  await saveShift(day(week, { days: [1, 2, 5], staffIds: [mine.cal] }));
  const away = { staffId: mine.cal, from: addDays(week, 1), to: addDays(week, 3) };
  expect(await actions.addTimeAway(away)).toEqual({ ok: true, shifts: 2 });
  const [saved] = (await team()).staff.find(({ id }) => id === mine.cal)!.staff_windows;
  expect(await actions.removeTimeAway(saved.id)).toEqual(ok);
  expect(await actions.removeTimeAway(saved.id)).toMatchObject(no);
  for (const bad of [
    { ...away, from: addDays(week, 4) },
    { ...away, to: addDays(week, 800) },
    { ...away, from: addDays(thisWeek, -20), to: addDays(thisWeek, -14) },
  ])
    expect(await actions.addTimeAway(bad)).toMatchObject(no);
});

test("saves opening hours, with closed days left out", async () => {
  const hours = [{ opens: "07:30", closes: "21:00" }, null, null, null, { opens: "18:00", closes: "02:00" }, { opens: "00:00", closes: "00:00" }, null];
  expect(await actions.saveOpeningHours(hours)).toEqual(ok);
  expect((await team()).opening_hours).toEqual([
    { weekday: 1, opens: "07:30:00", closes: "21:00:00" },
    { weekday: 5, opens: "18:00:00", closes: "02:00:00" },
    { weekday: 6, opens: "00:00:00", closes: "00:00:00" },
  ]);
  expect(await actions.saveOpeningHours(hours.with(0, null))).toEqual(ok);
  expect((await team()).opening_hours).toHaveLength(2);
});

test("won't change weeks that are over, or more than a year away", async () => {
  const last = addDays(thisWeek, -7);
  expect(await saveShift(day(last))).toMatchObject({ message: expect.stringContaining("over") });
  expect(await actions.copyLastWeek(last)).toMatchObject(no);
  expect(await saveShift(day(addDays(thisWeek, 378)))).toMatchObject({ message: expect.stringContaining("year") });
  const ids = await inTransaction(async (db) => {
    const { rows } = await db.query(
      `with w as (insert into rota_weeks (team_id, week_start) values ($1, $2) returning id)
       insert into shifts (team_id, rota_week_id, skill_id, during)
       select $1, id, $3, tstzrange($2::date + interval '9 hours', $2::date + interval '17 hours') from w returning id`,
      [madeTeams[0], last, mine.till],
    );
    return rows.map(({ id }) => id);
  });
  expect(ids).toHaveLength(1);
  expect(await actions.changeShifts({ week: last, changes: removeAll(await placesIn(last)) })).toMatchObject({
    message: expect.stringContaining("over"),
  });
  expect((await getRota(last)).shifts).toHaveLength(1);
});

test("a team's time zone and skills stay put while the rota uses them", async () => {
  await saveShift(day(freshWeek()));
  expect(await saveTeam({ ...details, timezone: "Europe/Paris" })).toMatchObject({
    message: expect.stringContaining("time zone"),
  });
  expect(await saveTeam({ ...details, restHours: 10 })).toEqual(ok);
  expect(await removeSkill(mine.till)).toMatchObject({ message: expect.stringContaining("still need") });
});

test("two managers saving at once can't corrupt the rota", async () => {
  const week = freshWeek();
  const results = await Promise.all(
    ["09:00", "10:00", "11:00", "12:00"].map((start) => at(alex, () => saveShift(day(week, { start })))),
  );
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  expect(await shown(week)).toHaveLength(1);
  expect(await version(week)).toBe(1);
  const different = await Promise.all(
    [mine.ben, mine.cal].map((id) => at(alex, () => saveShift(day(week, { staffIds: [id] })))),
  );
  expect(different).toEqual([ok, ok]);
  expect(await version(week)).toBe(3);
});

test("won't use or touch another team's rota", async () => {
  const week = freshWeek();
  as(priya);
  await saveShift(day(week, { skillIds: [theirs.till], staffIds: [theirs.ana] }));
  await actions.addTimeAway({ staffId: theirs.ana, from: week, to: week });
  await actions.saveOpeningHours(Array(7).fill({ opens: "09:00", closes: "17:00" }));
  const before = [await getRota(week), await team()] as const;
  const [place] = await placesIn(week);

  as(alex);
  expect(await saveShift(day(week, { skillIds: [theirs.till] }))).toMatchObject(no);
  expect(await saveShift(day(week, { skillIds: [mine.till, theirs.till] }))).toMatchObject(no);
  expect(await saveShift(day(week, { staffIds: [theirs.ana] }))).toMatchObject(no);
  for (const change of [
    { before: place, after: null },
    { before: place, after: { ...place, skillIds: [mine.till], staffId: mine.ana } },
    { before: { ...place, skillIds: [mine.till], staffId: null }, after: null },
    // Even its id can't be used again.
    { before: null, after: { ...place, skillIds: [mine.till], staffId: mine.ana } },
  ])
    expect(await actions.changeShifts({ week, changes: [change] })).toMatchObject(no);
  expect(await actions.copyLastWeek(addDays(week, 7))).toMatchObject(no);
  expect(await actions.addTimeAway({ staffId: theirs.ana, from: week, to: week })).toMatchObject(no);
  expect(await actions.removeTimeAway(before[1].staff[0].staff_windows[0].id)).toMatchObject(no);
  // Refused saves leave nothing behind, and reading only shows this team's shifts.
  expect((await getRota(week)).shifts).toEqual([]);
  expect(await version(week)).toBeNull();
  as(priya);
  expect([await getRota(week), await team()]).toEqual(before);
});

test("refuses anything that isn't what it asked for", async () => {
  const week = freshWeek();
  const uuid = crypto.randomUUID();
  const change = (changes: unknown) => actions.changeShifts({ week, changes } as never);
  for (const bad of ["", null, 7, {}, [], "x".repeat(300), "'; drop table shifts; --"] as never[]) {
    const calls = [
      actions.changeShifts(bad),
      actions.changeShifts({ week: bad, changes: [added()] }),
      change(bad),
      change([bad]),
      change([{ before: bad, after: null }]),
      // Seven minutes past midnight is a real start time.
      ...["id", "skillIds", "day", ...(bad === 7 ? [] : ["from"]), "to"].map((field) => change([added({ [field]: bad })])),
      ...(bad === null ? [] : [change([added({ staffId: bad })])]),
      actions.copyLastWeek(bad),
      actions.saveOpeningHours(bad),
      actions.saveOpeningHours(Array(7).fill(bad === null ? 1 : bad) as never),
      actions.addTimeAway(bad),
      actions.addTimeAway({ staffId: mine.ana, from: bad, to: week }),
      actions.addTimeAway({ staffId: bad, from: week, to: week }),
      actions.removeTimeAway(bad),
    ];
    for (const [index, result] of (await Promise.all(calls)).entries())
      expect([bad, index, result.ok]).toEqual([bad, index, false]);
  }
  for (const over of [
    { day: 7 },
    { day: -1 },
    { day: 0.5 },
    { from: -15 },
    { from: 1440, to: 1500 },
    { from: 540.5 },
    { to: 540 },
    { to: 530 },
    { to: 540 + 1440 },
    { to: NaN },
    { staffId: uuid },
    { skillIds: [uuid] },
    { skillIds: [mine.till, uuid] },
    { skillIds: [] },
    { skillIds: [mine.till, 7] },
    { skillIds: mine.till },
  ])
    expect([over, (await change([added(over)])).ok]).toEqual([over, false]);
  const one = added();
  for (const wrong of [
    [one, one],
    [{ before: null, after: null }],
    [{ before: one.after, after: added().after }],
    [{ before: one.after, after: null }],
    [one, added({ day: 9 })],
    Array.from({ length: 1001 }, () => added()),
  ])
    expect((await change(wrong)).ok).toBe(false);
  expect(await actions.changeShifts({ week: addDays(week, 1), changes: [one] })).toMatchObject(no);
  expect(await actions.saveOpeningHours(Array(6).fill(null))).toMatchObject(no);
  expect((await getRota(week)).shifts).toEqual([]);
});

test("keeps a week to a size the page can read in full", async () => {
  const week = freshWeek();
  const days = [0, 1, 2, 3, 4, 5, 6];
  const fifty = (start: string) => saveShift(day(week, { days, start, end: "23:00", staffIds: [], empty: 50 }));
  expect(await Promise.all([fifty("08:00"), fifty("09:00")])).toEqual([ok, ok]);
  expect(await fifty("10:00")).toMatchObject({ message: expect.stringContaining("1,000") });
  expect((await getRota(week)).shifts).toHaveLength(700);
  // The weeks around it are read in full too.
  expect(await actions.copyLastWeek(addDays(week, 7))).toMatchObject({ shifts: 700 });
  expect((await getRota(week)).shifts).toHaveLength(1400);
});

test("sends everyone without a login to log in", async () => {
  as(new Map());
  const week = freshWeek();
  const uuid = crypto.randomUUID();
  for (const call of [
    () => actions.changeShifts({ week, changes: [added()] }),
    () => actions.copyLastWeek(week),
    () => actions.saveOpeningHours(Array(7).fill(null)),
    () => actions.addTimeAway({ staffId: uuid, from: week, to: week }),
    () => actions.removeTimeAway(uuid),
    () => getRota(week),
  ])
    await expect(call()).rejects.toMatchObject({ digest: expect.stringContaining("/login") });
});
