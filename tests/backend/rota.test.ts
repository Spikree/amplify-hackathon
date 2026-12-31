import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as actions from "@/lib/rota";
import { addSkill, createTeam, removePerson, removeSkill, savePerson, saveTeam } from "@/lib/team";
import { addDays, mondayOf, dayAt, wall } from "@/rota/time";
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

const day = (week: string, over: Partial<actions.ShiftInput> = {}): actions.ShiftInput => ({
  week,
  days: [0],
  skillId: mine.till,
  start: "09:00",
  end: "17:00",
  staffIds: [mine.ana],
  empty: 0,
  ...over,
});
/** This week's shifts in a short form, in order. */
async function shown(week: string, ids = mine) {
  const names = Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name]));
  return (await getRota(week)).shifts
    .filter((shift) => shift.week === week)
    .map(({ start, end, staffId, skillId }) =>
      [new Date(wall(start, "Europe/London")).toISOString().slice(0, 16), (end - start) / 3_600_000, names[skillId], staffId && names[staffId]].join(" "),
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
  expect(await actions.saveShift(day(week, { days: [0, 1], staffIds: [mine.ana, mine.ben, mine.ana], empty: 1 }))).toEqual(ok);
  const rota = await getRota(week);
  expect(rota.shifts).toHaveLength(6);
  expect(rota.shifts.filter(({ staffId }) => !staffId)).toHaveLength(2);
  expect(await version(week)).toBe(1);
  expect(await actions.saveShift(day(week, { days: [2] }))).toEqual(ok);
  expect(await version(week)).toBe(2);
});

test("a shift that ends by its start time runs into the next day", async () => {
  as(sam);
  const week = addDays(springWeek, -14);
  const on = (over: Partial<actions.ShiftInput>) => actions.saveShift(day(week, { skillId: clocks.till, ...over }));
  await on({ days: [6], start: "22:00", end: "06:00", staffIds: [clocks.ana] });
  await on({ days: [5], start: "18:00", end: "00:00", staffIds: [clocks.ben] });
  expect(await shown(week, clocks)).toEqual([
    `${addDays(week, 5)}T18:00 6 till ben`,
    `${addDays(week, 6)}T22:00 8 till ana`,
  ]);
});

test("keeps clock times when the clocks change", async () => {
  as(sam);
  const on = (over: Partial<actions.ShiftInput>) => actions.saveShift(day(springWeek, { skillId: clocks.till, ...over }));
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
  await actions.saveShift(day(week, { staffIds: [mine.ana, mine.ben], empty: 1 }));
  const before = (await getRota(week)).shifts;
  const place = (of: typeof before, staffId: string | null) => of.find((shift) => shift.staffId === staffId)!.id;
  const change = day(week, {
    ids: before.map(({ id }) => id),
    days: [3],
    start: "10:00",
    skillId: mine.keys,
    staffIds: [mine.ben, mine.cal],
  });
  expect(await actions.saveShift(change)).toEqual(ok);
  const after = (await getRota(week)).shifts;
  expect(after).toHaveLength(2);
  expect(place(after, mine.ben)).toBe(place(before, mine.ben));
  expect(before.map(({ id }) => id)).toContain(place(after, mine.cal));
  expect((await shown(week)).map((text) => text.slice(11))).toEqual(
    expect.arrayContaining([expect.stringMatching(/7 keys ben$/), expect.stringMatching(/7 keys cal$/)]),
  );
  // One of those places has gone, so an old copy of the page can't bring it back.
  expect(await actions.saveShift(change)).toMatchObject(no);
  expect(await actions.removeShift(after.map(({ id }) => id))).toEqual(ok);
  expect((await getRota(week)).shifts).toEqual([]);
  expect(await actions.removeShift(after.map(({ id }) => id))).toMatchObject(no);
});

test("never books someone twice, and saves nothing when it refuses", async () => {
  const week = freshWeek();
  await actions.saveShift(day(week));
  const before = await shown(week);
  const twice = { message: "Ana is already working at that time on Monday." };
  expect(await actions.saveShift(day(week, { days: [0, 2], start: "16:00", end: "20:00" }))).toMatchObject(twice);
  expect(await actions.saveShift(day(week, { days: [2], start: "20:00", end: "19:00", staffIds: [mine.ben] }))).toEqual(ok);
  expect(await actions.saveShift(day(week, { days: [3], start: "18:00", end: "22:00", staffIds: [mine.ben] }))).toMatchObject(no);
  expect((await shown(week)).filter((text) => text.endsWith("ana"))).toEqual(before);
  expect(await version(week)).toBe(2);
  // Straight after the other shift is fine. Breaking a rest rule only gets a warning.
  expect(await actions.saveShift(day(week, { start: "17:00", end: "20:00", skillId: mine.keys }))).toEqual(ok);
});

test("copies last week once, and leaves a gap where someone can't work", async () => {
  const week = freshWeek();
  const next = addDays(week, 7);
  expect(await actions.copyLastWeek(next)).toMatchObject({ message: expect.stringContaining("nothing") });
  await savePerson({ ...somebody, name: "Dev" });
  const dev = (await team()).staff.find(({ display_name }) => display_name === "Dev")!.id;
  await actions.saveShift(day(week, { staffIds: [mine.ana, mine.ben, dev] }));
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
  await actions.saveShift(day(week, { days: [1, 2, 5], staffIds: [mine.cal] }));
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
  expect(await actions.saveShift(day(last))).toMatchObject({ message: expect.stringContaining("over") });
  expect(await actions.copyLastWeek(last)).toMatchObject(no);
  expect(await actions.saveShift(day(addDays(thisWeek, 378)))).toMatchObject({ message: expect.stringContaining("year") });
  const ids = await inTransaction(async (db) => {
    const { rows } = await db.query(
      `with w as (insert into rota_weeks (team_id, week_start) values ($1, $2) returning id)
       insert into shifts (team_id, rota_week_id, skill_id, during)
       select $1, id, $3, tstzrange($2::date + interval '9 hours', $2::date + interval '17 hours') from w returning id`,
      [madeTeams[0], last, mine.till],
    );
    return rows.map(({ id }) => id);
  });
  expect(await actions.removeShift(ids)).toMatchObject({ message: expect.stringContaining("over") });
  expect((await getRota(last)).shifts).toHaveLength(1);
});

test("a team's time zone and skills stay put while the rota uses them", async () => {
  await actions.saveShift(day(freshWeek()));
  expect(await saveTeam({ ...details, timezone: "Europe/Paris" })).toMatchObject({
    message: expect.stringContaining("time zone"),
  });
  expect(await saveTeam({ ...details, restHours: 10 })).toEqual(ok);
  expect(await removeSkill(mine.till)).toMatchObject({ message: expect.stringContaining("still need") });
});

test("two managers saving at once can't corrupt the rota", async () => {
  const week = freshWeek();
  const results = await Promise.all(
    ["09:00", "10:00", "11:00", "12:00"].map((start) => at(alex, () => actions.saveShift(day(week, { start })))),
  );
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  expect(await shown(week)).toHaveLength(1);
  expect(await version(week)).toBe(1);
  const different = await Promise.all(
    [mine.ben, mine.cal].map((id) => at(alex, () => actions.saveShift(day(week, { staffIds: [id] })))),
  );
  expect(different).toEqual([ok, ok]);
  expect(await version(week)).toBe(3);
});

test("won't use or touch another team's rota", async () => {
  const week = freshWeek();
  as(priya);
  await actions.saveShift(day(week, { skillId: theirs.till, staffIds: [theirs.ana] }));
  await actions.addTimeAway({ staffId: theirs.ana, from: week, to: week });
  await actions.saveOpeningHours(Array(7).fill({ opens: "09:00", closes: "17:00" }));
  const before = [await getRota(week), await team()] as const;
  const ids = before[0].shifts.map(({ id }) => id);

  as(alex);
  expect(await actions.saveShift(day(week, { skillId: theirs.till }))).toMatchObject(no);
  expect(await actions.saveShift(day(week, { staffIds: [theirs.ana] }))).toMatchObject(no);
  expect(await actions.saveShift(day(week, { ids }))).toMatchObject(no);
  expect(await actions.removeShift(ids)).toMatchObject(no);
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
  for (const bad of ["", null, 7, {}, [], "x".repeat(300), "'; drop table shifts; --"] as never[]) {
    const calls = [
      actions.saveShift(bad),
      actions.saveShift(day(bad)),
      actions.saveShift(day(week, { days: bad })),
      actions.saveShift(day(week, { days: [bad] })),
      actions.saveShift(day(week, { skillId: bad })),
      actions.saveShift(day(week, { start: bad })),
      actions.saveShift(day(week, { end: bad })),
      actions.saveShift(day(week, { staffIds: [bad] })),
      actions.saveShift(day(week, { ids: bad })),
      actions.removeShift(bad),
      actions.removeShift([bad]),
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
    { week: addDays(week, 1) },
    { days: [7] },
    { days: [-1] },
    { days: [0.5] },
    { start: "9:00" },
    { start: "24:00" },
    { end: "09:00" },
    { staffIds: [], empty: 0 },
    { empty: -1 },
    { empty: 51 },
    { empty: NaN },
    { ids: [uuid] },
    { ids: [uuid], days: [0, 1] },
    { staffIds: [uuid] },
    { skillId: uuid },
  ])
    expect([over, (await actions.saveShift(day(week, over))).ok]).toEqual([over, false]);
  expect(await actions.saveOpeningHours(Array(6).fill(null))).toMatchObject(no);
  expect((await getRota(week)).shifts).toEqual([]);
});

test("keeps a week to a size the page can read in full", async () => {
  const week = freshWeek();
  const days = [0, 1, 2, 3, 4, 5, 6];
  const fifty = (start: string) => actions.saveShift(day(week, { days, start, end: "23:00", staffIds: [], empty: 50 }));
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
    () => actions.saveShift(day(week)),
    () => actions.removeShift([uuid]),
    () => actions.copyLastWeek(week),
    () => actions.saveOpeningHours(Array(7).fill(null)),
    () => actions.addTimeAway({ staffId: uuid, from: week, to: week }),
    () => actions.removeTimeAway(uuid),
    () => getRota(week),
  ])
    await expect(call()).rejects.toMatchObject({ digest: expect.stringContaining("/login") });
});
