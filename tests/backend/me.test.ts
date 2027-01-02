import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { getMyShifts } from "@/lib/me";
import { markOut } from "@/lib/repairs";
import { addTimeAway, changeShifts } from "@/lib/rota";
import { addSkill, createTeam, makeStaffLink, removePerson, savePerson, saveTeam, turnOffStaffLink } from "@/lib/team";
import type { Place } from "@/rota/edit";
import type { MyShifts } from "@/rota/mine";
import { addDays, dayAt, mondayOf, weekdayOf } from "@/rota/time";
import { closeDb, inTransaction } from "@/server/db";
import { getTeam, type Team } from "@/server/team";
import { as, newManager, type Jar } from "./fakeNext";

vi.mock("next/headers", () => import("./fakeNext"));
vi.mock("next/cache", () => import("./fakeNext"));

const zone = "Europe/London";
const details = { name: "Corner Cafe", timezone: zone, restHours: 11, weekHours: 48 };
const today = dayAt(Date.now(), zone);
const thisWeek = mondayOf(today);
const nextWeek = addDays(thisWeek, 7);
const ok = { ok: true };
const no = { ok: false };
const nobody: Jar = new Map();

let alex: Jar, priya: Jar;
type Names = "till" | "keys" | "ana" | "ben";
let mine: Record<Names, string>, theirs: Record<Names, string>;
const madeTeams: string[] = [];
const team = async () => (await getTeam()) as Team;

async function start(jar: Jar) {
  as(jar);
  expect(await createTeam(details)).toEqual(ok);
  for (const name of ["Till", "Keys"]) await addSkill(name);
  const skillIds = (await team()).skills.map(({ id }) => id);
  for (const name of ["Ana", "Ben"])
    await savePerson({ name, phone: "07700 900123", email: `${name}@example.com`, agreed: true, weekHours: 40, skillIds });
  const made = await team();
  madeTeams.push(made.id);
  return Object.fromEntries([
    ...made.skills.map(({ id, name }) => [name.toLowerCase(), id]),
    ...made.staff.map(({ id, display_name }) => [display_name.toLowerCase(), id]),
  ]) as typeof mine;
}

beforeAll(async () => {
  [alex, priya] = await Promise.all(["Alex", "Priya"].map(newManager));
  mine = await start(alex);
  theirs = await start(priya);
});
beforeEach(async () => {
  await inTransaction(async (db) => {
    for (const table of ["incidents", "rota_weeks", "staff_windows"])
      await db.query(`delete from ${table} where team_id = any($1)`, [madeTeams]);
    await db.query("update teams set staff_weeks_ahead = 1 where id = any($1)", [madeTeams]);
  });
  as(alex);
});
afterAll(async () => {
  await inTransaction(async (db) => {
    for (const table of ["incidents where team_id", "rota_weeks where team_id", "teams where id"])
      await db.query(`delete from ${table} = any($1)`, [madeTeams]);
  });
  await closeDb();
});

/** Adds places to a week. Gives back their ids. */
async function add(week: string, ...places: (Partial<Place> & { staffId: string | null })[]) {
  const made = places.map((over) => ({ id: crypto.randomUUID(), skillIds: [mine.till], day: 0, from: 540, to: 1020, ...over }));
  expect(await changeShifts({ week, changes: made.map((after) => ({ before: null, after })) })).toEqual(ok);
  return made.map(({ id }) => id);
}
async function link(staffId: string) {
  const made = await makeStaffLink(staffId);
  if (!made.ok) throw new Error(made.message);
  return made.token;
}
/** What the link shows, from a browser with no login. */
async function open(token: string): Promise<MyShifts> {
  as(nobody);
  const mine = await getMyShifts(token);
  as(alex);
  if (!mine.ok) throw new Error("That link doesn't work.");
  return mine;
}

test("a link shows someone their own shifts, and nothing about anyone else", async () => {
  const token = await link(mine.ana);
  const [monday] = await add(
    nextWeek,
    { staffId: mine.ana, skillIds: [mine.till, mine.keys] },
    { staffId: mine.ben },
    { staffId: null, day: 1 },
  );
  // Ends at 2am, which is still Saturday's shift.
  const [late] = await add(nextWeek, { staffId: mine.ana, day: 5, from: 1080, to: 1560 });
  const seen = await open(token);
  expect(seen).toEqual({
    ok: true,
    name: "Ana",
    team: "Corner Cafe",
    today,
    weeks: [
      { week: thisWeek, planned: false, minutes: 0, shifts: [] },
      {
        week: nextWeek,
        planned: true,
        minutes: 960,
        shifts: [
          { id: monday, day: nextWeek, from: 540, to: 1020, skills: ["Keys", "Till"], out: false, over: false },
          { id: late, day: addDays(nextWeek, 5), from: 1080, to: 1560, skills: ["Till"], out: false, over: false },
        ],
      },
    ],
  });
  expect(JSON.stringify(seen)).not.toMatch(/Ben|07700|example\.com/);
  expect((await open(await link(mine.ben))).weeks[1].shifts).toHaveLength(1);
});

test("a change to the rota shows the next time they look", async () => {
  const token = await link(mine.ana);
  const [id] = await add(nextWeek, { staffId: mine.ana });
  const place: Place = { id, skillIds: [mine.till], staffId: mine.ana, day: 0, from: 540, to: 1020 };
  const moved = { ...place, day: 2, from: 600 };
  expect(await changeShifts({ week: nextWeek, changes: [{ before: place, after: moved }] })).toEqual(ok);
  expect((await open(token)).weeks[1].shifts).toMatchObject([{ id, day: addDays(nextWeek, 2), from: 600 }]);
  await changeShifts({ week: nextWeek, changes: [{ before: moved, after: { ...moved, staffId: mine.ben } }] });
  expect((await open(token)).weeks[1]).toMatchObject({ planned: true, shifts: [] });
});

test("the manager chooses how many weeks they can see", async () => {
  const token = await link(mine.ana);
  for (const weeks of [0, 1, 2, 3]) await add(addDays(nextWeek, 7 * weeks), { staffId: mine.ana });
  const seen = async () => (await open(token)).weeks.map(({ week }) => week);
  expect(await seen()).toEqual([thisWeek, nextWeek]);
  expect(await saveTeam({ ...details, weeksAhead: 3 })).toEqual(ok);
  expect(await seen()).toEqual([0, 1, 2, 3].map((weeks) => addDays(thisWeek, 7 * weeks)));
  // Saving the other settings leaves it alone.
  expect(await saveTeam(details)).toEqual(ok);
  expect(await seen()).toHaveLength(4);
  expect(await saveTeam({ ...details, weeksAhead: 0 })).toEqual(ok);
  expect(await seen()).toEqual([thisWeek]);
  for (const weeksAhead of [-1, 13, 1.5, "2", NaN])
    expect(await saveTeam({ ...details, weeksAhead: weeksAhead as number })).toMatchObject(no);
  // The other team's links haven't changed.
  as(priya);
  expect((await team()).staff_weeks_ahead).toBe(1);
});

test("says which shifts they're marked as out or away for, and which are over", async () => {
  const token = await link(mine.ana);
  const [monday, tuesday, thursday] = await add(
    nextWeek,
    { staffId: mine.ana },
    { staffId: mine.ana, day: 1 },
    { staffId: mine.ana, day: 3 },
  );
  expect(await markOut({ staffId: mine.ana, shiftId: monday, length: "shift" })).toEqual(ok);
  const wednesday = addDays(nextWeek, 3);
  expect(await addTimeAway({ staffId: mine.ana, from: wednesday, to: wednesday })).toMatchObject(ok);
  expect((await open(token)).weeks[1].shifts.map(({ id, out }) => [id, out])).toEqual([
    [monday, true],
    [tuesday, false],
    [thursday, true],
  ]);

  // One that's finished still shows this week. Last week only shows if it's still going on.
  const move = (id: string, from: string, to: string) =>
    inTransaction((db) =>
      db.query("update shifts set during = tstzrange(now() + $2::interval, now() + $3::interval) where id = $1", [id, from, to]),
    );
  const day = weekdayOf(today);
  const [over] = await add(thisWeek, { staffId: mine.ana, day });
  await move(over, "-2 minutes", "-1 minute");
  expect((await open(token)).weeks[0].shifts).toMatchObject([{ id: over, over: true }]);
  const [ended, stillOn] = await inTransaction(async (db) => {
    const { rows } = await db.query(
      `with w as (insert into rota_weeks (team_id, week_start) values ($1, $2) returning id),
       s as (
         insert into shifts (team_id, rota_week_id, skill_id, during)
         select $1, w.id, $3, tstzrange(now() + make_interval(mins => a), now() + make_interval(mins => b))
         from w, (values (-20, -10), (-9, 60)) as t (a, b) returning id, during
       ), a as (
         insert into assignments (shift_id, team_id, staff_id, during) select id, $1, $4, during from s
       )
       select id from s order by during`,
      [(await team()).id, addDays(thisWeek, -7), mine.till, mine.ben],
    );
    return rows.map(({ id }) => id);
  });
  const [first] = (await open(await link(mine.ben))).weeks;
  expect(first).toMatchObject({ minutes: 0, shifts: [{ id: stillOn, over: false }] });
  expect(first.shifts.map(({ id }) => id)).not.toContain(ended);
});

test("a link stops working once it's replaced, turned off, or they leave the team", async () => {
  const works = async (token: string) => {
    as(nobody);
    const { ok } = await getMyShifts(token);
    as(alex);
    return ok;
  };
  const made = async (id: string) => (await team()).staff.find((person) => person.id === id)?.link_made_at;
  await turnOffStaffLink(mine.ana);
  expect(await made(mine.ana)).toBeNull();
  const first = await link(mine.ana);
  expect(await works(first)).toBe(true);
  expect(await made(mine.ana)).toEqual(expect.any(String));
  const second = await link(mine.ana);
  expect([await works(first), await works(second)]).toEqual([false, true]);
  expect(await turnOffStaffLink(mine.ana)).toEqual(ok);
  expect(await works(second)).toBe(false);

  expect(await savePerson({ name: "Cal", phone: "", email: "", agreed: false, weekHours: 40, skillIds: [] })).toEqual(ok);
  const cal = (await team()).staff.find(({ display_name }) => display_name === "Cal")!.id;
  const last = await link(cal);
  expect(await works(last)).toBe(true);
  expect(await removePerson(cal)).toEqual(ok);
  expect(await works(last)).toBe(false);
  expect(await makeStaffLink(cal)).toMatchObject(no);
});

test("refuses anything that isn't a link", async () => {
  const token = await link(mine.ana);
  as(nobody);
  for (const bad of ["", "nope", `${token}a`, token.slice(1), "a".repeat(43), "a".repeat(5000), null, undefined, 7, {}, [token], { token }])
    expect([bad, await getMyShifts(bad as string)]).toEqual([bad, no]);
});

test("only that team's managers can make or turn off a link", async () => {
  const token = await link(mine.ana);
  as(priya);
  expect(await makeStaffLink(mine.ana)).toMatchObject(no);
  expect(await turnOffStaffLink(mine.ana)).toMatchObject(no);
  for (const bad of ["", "nope", null, { id: theirs.ana }]) {
    expect(await makeStaffLink(bad as string)).toMatchObject(no);
    expect(await turnOffStaffLink(bad as string)).toMatchObject(no);
  }
  as(nobody);
  for (const action of [makeStaffLink, turnOffStaffLink])
    await expect(action(mine.ana)).rejects.toMatchObject({ digest: expect.stringContaining("/login") });
  expect(await getMyShifts(token)).toMatchObject({ ok: true, name: "Ana" });
  // The same shift can't show on someone else's link, whichever team they're in.
  as(alex);
  await add(nextWeek, { staffId: mine.ana });
  as(priya);
  const other = await link(theirs.ana);
  expect((await open(other)).weeks.flatMap(({ shifts }) => shifts)).toEqual([]);
});
