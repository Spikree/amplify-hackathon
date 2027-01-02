import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as actions from "@/lib/repairs";
import { addTimeAway, changeShifts, copyLastWeek } from "@/lib/rota";
import { addSkill, createTeam, removePerson, savePerson, saveTeam } from "@/lib/team";
import type { Place } from "@/rota/edit";
import { addDays, dayAt, instantAt, mondayOf } from "@/rota/time";
import { getToken } from "@/server/auth";
import { closeDb, inTransaction, type Db } from "@/server/db";
import { getLeftEmpty, getOpenRepair, getPastRepairs } from "@/server/repairs";
import { getRota } from "@/server/rota";
import { getTeam, type Team } from "@/server/team";
import { backendUrl } from "../local-backend";
import { as, at, newManager, type Jar } from "./fakeNext";

vi.mock("next/headers", () => import("./fakeNext"));
vi.mock("next/cache", () => import("./fakeNext"));

/** While this is set, the database fails at the first query that matches it. */
const breaks = vi.hoisted(() => ({ at: undefined as RegExp | undefined }));
vi.mock("@/server/db", async (load) => {
  const real = await load<typeof import("@/server/db")>();
  const inTransaction: typeof real.inTransaction = (work) =>
    real.inTransaction((db) => {
      const query = (sql: string, values?: unknown[]) => {
        if (breaks.at?.test(sql)) throw new Error("the database stopped here");
        return db.query(sql, values);
      };
      return work({ query } as Db);
    });
  return { ...real, inTransaction };
});

const zone = "Europe/London";
const details = { name: "Corner Cafe", timezone: zone, restHours: 11, weekHours: 48 };
const thisWeek = mondayOf(dayAt(Date.now(), zone));
/** Weeks this test has used. They're three apart, so they can't get in each other's way. */
let used = 0;
const freshWeek = () => addDays(thisWeek, 21 * ++used);
const ok = { ok: true };
const no = { ok: false };

let alex: Jar, priya: Jar;
type Names = "till" | "keys" | "ana" | "ben" | "cal";
let mine: Record<Names, string>, theirs: Record<Names, string>;
const madeTeams: string[] = [];
const team = async () => (await getTeam()) as Team;

/** Ana and Ben know everything. Cal only knows the till. */
async function start(jar: Jar) {
  as(jar);
  expect(await createTeam(details)).toEqual(ok);
  for (const name of ["Till", "Keys"]) await addSkill(name);
  const { skills } = await team();
  for (const name of ["Ana", "Ben", "Cal"])
    await savePerson({
      name,
      phone: "",
      email: "",
      agreed: name === "Ben",
      weekHours: 40,
      skillIds: skills.flatMap((skill) => (skill.name === "Till" || name !== "Cal" ? skill.id : [])),
    });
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
  breaks.at = undefined;
  used = 0;
  // Each test starts with an empty rota, and nobody out.
  await inTransaction(async (db) => {
    for (const table of ["incidents", "rota_weeks"])
      await db.query(`delete from ${table} where team_id = any($1)`, [madeTeams]);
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
  const made = places.map((over) => ({
    id: crypto.randomUUID(),
    skillIds: [mine.till],
    day: 0,
    from: 540,
    to: 1020,
    ...over,
  }));
  expect(await changeShifts({ week, changes: made.map((after) => ({ before: null, after })) })).toEqual(ok);
  return made.map(({ id }) => id);
}

/** Monday: Ana opens up and Ben is on the till, so Ben can only cover if Cal takes the till. */
async function monday(week = freshWeek(), names = mine) {
  const [open, till] = await add(
    week,
    { staffId: names.ana, skillIds: [names.keys], from: 420, to: 900 },
    { staffId: names.ben, skillIds: [names.till] },
  );
  return { week, open, till };
}
type Monday = Awaited<ReturnType<typeof monday>>;

const incident = async () => (await getOpenRepair())!;
const out = (staffId: string, shiftId: string, length: actions.OutInput["length"] = "shift") =>
  actions.markOut({ staffId, shiftId, length });
/** What someone says about some shifts. With a swap, each can have a shift they'd give up for it. */
const say = async (
  reply: actions.AnswerInput["reply"],
  staffId: string,
  ...shifts: (string | actions.AnswerInput["asked"][number])[]
) =>
  actions.saveAnswer({
    incidentId: (await incident()).id,
    staffId,
    asked: shifts.map((shift) => (typeof shift === "string" ? { shiftId: shift } : shift)),
    reply,
  });
const saidSoFar = async () =>
  (await incident()).answers.map(({ staffId, shiftId, reply }) => [staffId, shiftId, reply]);
const whoIsOn = async (week: string) =>
  Object.fromEntries((await getRota(week)).shifts.map(({ id, staffId }) => [id, staffId]));
const version = async (week: string) => (await getRota(week)).versions[week];

/** Ben opens up for Ana if Cal takes the till. */
const benIfCal = ({ open, till }: Pick<Monday, "open" | "till">) => [
  { shiftId: open, staffId: mine.ben, givesUp: till },
  { shiftId: till, staffId: mine.cal },
];

/** Marks Ana as out, and has Ben and Cal say yes. Gives back the repair, ready to apply. */
async function agreedSwap({ week, open, till }: Monday): Promise<actions.RepairInput> {
  expect(await out(mine.ana, open)).toEqual(ok);
  expect(await say("yes", mine.ben, { shiftId: open, givesUp: till })).toEqual(ok);
  expect(await say("yes", mine.cal, till)).toEqual(ok);
  return {
    id: crypto.randomUUID(),
    incidentId: (await incident()).id,
    changes: benIfCal({ open, till }),
    uncovered: [],
    versions: [{ week, version: await version(week) }],
    provenBest: true,
  };
}

const log = async (incidentId: string) => {
  const { rows } = await inTransaction((db) =>
    db.query("select kind, staff_id, shift_id from events where incident_id = $1 order by id", [incidentId]),
  );
  return rows.map(({ kind, staff_id, shift_id }) => [kind, staff_id, shift_id]);
};

// ---------- Who is out ----------

test("works out how long someone is out for", async () => {
  const week = freshWeek();
  const night = { staffId: mine.ana, from: 1320, to: 1800 };
  const time = (day: number, hour: number) => instantAt(addDays(week, day), hour * 60, zone);
  const [, last] = [await add(addDays(week, -7), { ...night, day: 6 }), await add(week,
    { staffId: mine.ana, from: 840, to: 1080 },
    { ...night, day: 0 },
    { staffId: mine.ana, day: 2 },
    { ...night, day: 6 },
  )];
  const [afternoon, , wednesday] = last;
  const range = async (shiftId: string, length: actions.OutInput["length"]) => {
    expect(await out(mine.ana, shiftId, length)).toEqual(ok);
    const { out: [absence], ...open } = await incident();
    expect(absence.staffId).toBe(mine.ana);
    expect(open.answers).toEqual([]);
    expect(await actions.cancelOut([absence.id])).toEqual(ok);
    expect(await getOpenRepair()).toBeNull();
    return absence.range;
  };
  expect(await range(afternoon, "shift")).toEqual({ start: time(0, 14), end: time(0, 18) });
  // Last night's shift ends at 6am, and tonight's ends at 6am tomorrow.
  expect(await range(afternoon, "day")).toEqual({ start: time(0, 6), end: time(1, 6) });
  expect(await range(wednesday, "day")).toEqual({ start: time(2, 0), end: time(3, 0) });
  expect(await range(wednesday, "week")).toEqual({ start: time(2, 0), end: time(7, 6) });
});

test("a day when the clocks change is a whole day", async () => {
  const lastDay = [0, 1].map((years) => `${Number(thisWeek.slice(0, 4)) + years}-03-31`);
  const week = lastDay.map((day) => mondayOf(addDays(day, -6))).find((day) => day > addDays(thisWeek, 7))!;
  const [sunday] = await add(week, { staffId: mine.ana, day: 6 });
  await out(mine.ana, sunday, "day");
  const { range } = (await incident()).out[0];
  expect((range.end - range.start) / 3_600_000).toBe(23);
  await changeShifts({ week, changes: [{ before: (await placeOf(week, sunday))!, after: null }] });
});
async function placeOf(week: string, id: string): Promise<Place | undefined> {
  const { placeShifts } = await import("@/rota/week");
  const { asPlace } = await import("@/rota/edit");
  return placeShifts((await getRota(week)).shifts, week, zone).filter((shift) => shift.id === id).map(asPlace)[0];
}

test("a second person who is out joins the same repair, and can't keep a promise to cover", async () => {
  const { open, till } = await monday();
  expect(await out(mine.ana, open)).toEqual(ok);
  const first = await incident();
  await say("yes", mine.ben, open);
  await say("no", mine.cal, till);
  // Two managers mark the same person at once, and it only counts once.
  expect(await Promise.all([1, 2].map(() => at(alex, () => out(mine.ben, till, "day"))))).toEqual([ok, ok]);
  expect(await out(mine.ben, till)).toEqual(ok);
  const both = await incident();
  expect(both.id).toBe(first.id);
  expect(both.openedAt).toBe(first.openedAt);
  // In the order they'll be missed. Ben is out from midnight.
  expect(both.out.map(({ staffId }) => staffId)).toEqual([mine.ben, mine.ana]);
  expect(await saidSoFar()).toEqual([[mine.cal, till, "no"]]);
  expect((await log(first.id)).filter(([kind]) => kind === "out")).toEqual([
    ["out", mine.ana, open],
    ["out", mine.ben, till],
  ]);
  expect(await say("yes", mine.ben, open)).toMatchObject({ message: "Ben is out then, so they can’t cover." });
  expect(await actions.cancelOut([both.out[0].id])).toEqual(ok);
  expect((await incident()).out).toHaveLength(1);
  expect(await actions.cancelOut([both.out[0].id])).toMatchObject(no);
  expect(await actions.cancelOut([both.out[1].id])).toEqual(ok);
  expect(await getOpenRepair()).toBeNull();
});

test("someone who is out can still cover at another time", async () => {
  const { week, open, till } = await monday();
  const [sunday] = await add(week, { staffId: mine.ben, day: 6 });
  await out(mine.ana, open);
  // Ana is only out on Monday morning. Being marked out again doesn't undo what they said about Sunday.
  expect(await say("yes", mine.ana, sunday)).toEqual(ok);
  expect(await say("yes", mine.ana, till)).toMatchObject({ message: "Ana is out then, so they can’t cover." });
  expect(await out(mine.ana, open, "day")).toEqual(ok);
  expect(await saidSoFar()).toEqual([[mine.ana, sunday, "yes"]]);
});

test("someone can only be out for a shift of their own that hasn't started", async () => {
  const { week, open, till } = await monday();
  const [next] = await add(week, { staffId: mine.ana, day: 1 });
  expect(await out(mine.ana, till)).toMatchObject(no);
  expect(await out(mine.cal, till)).toMatchObject(no);
  const move = (shiftId: string, from: string, to: string) =>
    inTransaction((db) =>
      db.query("update shifts set during = tstzrange(now() + $2::interval, now() + $3::interval) where id = $1", [shiftId, from, to]),
    );
  await move(open, "-72 hours", "-70 hours");
  await move(next, "-1 hour", "1 hour");
  for (const shiftId of [open, next])
    for (const length of ["shift", "day", "week"] as const)
      expect(await out(mine.ana, shiftId, length)).toMatchObject({ message: expect.stringContaining("started") });
  expect(await getOpenRepair()).toBeNull();
});

test("someone who can come in after all frees whoever was going to cover for them", async () => {
  const { week, open, till } = await monday();
  const [other] = await add(week, { staffId: mine.cal, day: 3 });
  await out(mine.ana, open);
  await out(mine.cal, other);
  await say("yes", mine.ben, open);
  const { id, out: absent } = await incident();
  expect(await actions.cancelOut([absent[0].id])).toEqual(ok);
  expect(await saidSoFar()).toEqual([]);
  expect((await incident()).id).toBe(id);
  await say("yes", mine.ben, other);
  expect(await actions.cancelOut([absent[1].id])).toEqual(ok);
  expect(await getOpenRepair()).toBeNull();
  expect(await whoIsOn(week)).toMatchObject({ [open]: mine.ana, [till]: mine.ben, [other]: mine.cal });
  const [past] = await getPastRepairs();
  expect(past).toMatchObject({ id, coveredAt: null, closedAt: expect.any(Number) });
  expect(past.steps.map(({ kind, staffId }) => [kind, staffId])).toEqual([
    ["out", mine.ana],
    ["out", mine.cal],
    ["yes", mine.ben],
    ["back", mine.ana],
    ["yes", mine.ben],
    ["back", mine.cal],
  ]);
});

test("the history goes back further than one batch, newest first, with the right steps in each", async () => {
  const { id: teamId } = await team();
  const before = (await getPastRepairs()).map(({ id }) => id);
  const many = await inTransaction(async (db) => {
    const { rows } = await db.query(
      `insert into incidents (team_id, opened_at, closed_at)
       select $1, now() + make_interval(mins => n), now() + make_interval(mins => n + 1)
       from generate_series(1, 45) n returning id, opened_at`,
      [teamId],
    );
    await db.query(
      `insert into events (team_id, incident_id, actor, kind, staff_id)
       select $1, id, 'manager', kind, $3 from unnest($2::uuid[]) id, unnest(array['out', 'back']) kind order by id, kind desc`,
      [teamId, rows.map(({ id }) => id), mine.ana],
    );
    return rows.sort((a, b) => b.opened_at - a.opened_at).map(({ id }): string => id);
  });
  try {
    const past = await getPastRepairs();
    expect(past.map(({ id }) => id)).toEqual([...many, ...before]);
    for (const { steps } of past.slice(0, 45)) expect(steps.map(({ kind }) => kind)).toEqual(["out", "back"]);
  } finally {
    // The other tests here look at the newest one.
    await inTransaction((db) => db.query("delete from incidents where id = any($1)", [many]));
  }
});

test("cover only needs the skills that nobody else on the shift brings", async () => {
  const week = freshWeek();
  const skillIds = [mine.till, mine.keys];
  // Cal is staying on Monday, and only knows the till. On Tuesday, Ben can do it all.
  const [ana, , extra, ben, cal] = await add(
    week,
    { staffId: mine.ana, skillIds },
    { staffId: mine.cal, skillIds },
    { staffId: mine.cal, day: 3 },
    { staffId: mine.ben, skillIds, day: 1 },
    { staffId: mine.cal, skillIds, day: 1 },
  );
  const cover = async (shiftId: string, staffId: string) =>
    actions.applyRepair({
      id: crypto.randomUUID(),
      incidentId: (await incident()).id,
      changes: [{ shiftId, staffId }],
      uncovered: [],
      versions: [{ week, version: await version(week) }],
      provenBest: true,
    });
  await out(mine.ana, ana);
  expect((await say("yes", mine.ben, ana)).ok).toBe(true);
  expect(await cover(ana, mine.ben)).toEqual(ok);

  // With Ben out on Tuesday, keys are missing. Someone who only knows the till isn't enough.
  await savePerson({ name: "Dee", phone: "", email: "", agreed: true, weekHours: 40, skillIds: [mine.till] });
  const dee = (await team()).staff.find(({ display_name }) => display_name === "Dee")!.id;
  await out(mine.ben, ben);
  await say("yes", dee, ben);
  expect(await cover(ben, dee)).toMatchObject(no);
  await actions.cancelOut((await incident()).out.map(({ id }) => id));
  // With Cal out instead, Ben still has the keys, so Dee is enough.
  await out(mine.cal, cal);
  await say("yes", dee, cal);
  expect(await cover(cal, dee)).toEqual(ok);
  expect(await whoIsOn(week)).toMatchObject({ [ana]: mine.ben, [ben]: mine.ben, [cal]: dee, [extra]: mine.cal });
  expect(await removePerson(dee)).toEqual(ok);
});

// ---------- What people say ----------

test("keeps the newest answer from each person, for each shift", async () => {
  const { week, open, till } = await monday();
  await out(mine.ana, open);
  expect(await say("no_answer", mine.ben, open)).toEqual(ok);
  expect(await say("yes", mine.ben, open)).toEqual(ok);
  expect(await say("yes", mine.cal, till)).toEqual(ok);
  // Saying no to more doesn't undo the yes.
  const [extra] = await add(week, { staffId: null, day: 2 });
  expect(await say("no", mine.cal, extra)).toEqual(ok);
  expect(await saidSoFar()).toEqual([
    [mine.ben, open, "yes"],
    [mine.cal, till, "yes"],
    [mine.cal, extra, "no"],
  ]);
  const { id } = await incident();
  // The wrong button was pressed.
  expect(await actions.takeBack({ incidentId: id, staffId: mine.cal, reply: "no" })).toEqual(ok);
  expect(await actions.takeBack({ incidentId: id, staffId: mine.cal, reply: "no" })).toMatchObject(no);
  expect(await saidSoFar()).toEqual([[mine.ben, open, "yes"], [mine.cal, till, "yes"]]);
  expect(await actions.startAgain(id)).toEqual(ok);
  expect(await saidSoFar()).toEqual([]);
  expect((await log(id)).map(([kind]) => kind)).toEqual([
    "out", "no_answer", "yes", "yes", "no", "answer_cleared", "started_again",
  ]);
});

test("only lets one person say yes to a shift", async () => {
  const { week, open } = await monday();
  const [other] = await add(week, { staffId: mine.ana, day: 2 });
  await out(mine.ana, open, "week");
  const answers = await Promise.all(
    [mine.ben, mine.cal].map((person) => at(alex, () => say("yes", person, other))),
  );
  expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
  expect(answers.find((answer) => !answer.ok)).toMatchObject({ message: expect.stringMatching(/^(Ben|Cal) has already said yes/) });
  expect(await saidSoFar()).toHaveLength(1);
});

test("a yes has to come before the shift starts, but still counts after that", async () => {
  const cafe = await monday();
  const repair = await agreedSwap(cafe);
  await inTransaction(async (db) => {
    // An hour ago, for the rest of today. Ana was marked as out for the same time.
    for (const table of ["shifts where id = any($1)", "absences where cancelled_at is null and team_id = any($2)"])
      await db.query(
        `update ${table.replace(" where", " set during = tstzrange(now() - interval '1 hour', now() + interval '7 hours') where")}
         and ($1::uuid[] is not null and $2::uuid[] is not null)`,
        [[cafe.open, cafe.till], [madeTeams[0]]],
      );
  });
  expect(await say("yes", mine.ben, cafe.open)).toMatchObject({ message: expect.stringContaining("started") });
  expect(await actions.applyRepair(repair)).toEqual(ok);
  expect(await whoIsOn(cafe.week)).toMatchObject({ [cafe.open]: mine.ben, [cafe.till]: mine.cal });
});

test("a yes is for one exact shift, so changing it by hand means asking again", async () => {
  const cafe = await monday();
  const repair = await agreedSwap(cafe);
  const place = (await placeOf(cafe.week, cafe.till))!;
  await changeShifts({ week: cafe.week, changes: [{ before: place, after: { ...place, to: place.to + 60 } }] });
  // Cal said yes to different hours, and Ben said yes to giving up different ones.
  expect(await saidSoFar()).toEqual([]);
  expect(await actions.applyRepair(repair)).toMatchObject(no);
  const now = [{ week: cafe.week, version: await version(cafe.week) }];
  expect(await actions.applyRepair({ ...repair, versions: now })).toMatchObject({
    message: expect.stringContaining("Not everyone has said yes"),
  });
});

// ---------- Swapping shifts ----------

/** Ana has the keys on Monday and Ben has them on Thursday. Ana is out on Monday, so they could swap. */
async function couldSwap() {
  const week = freshWeek();
  const keys = { skillIds: [mine.keys] };
  const [monday, thursday] = await add(week, { ...keys, staffId: mine.ana }, { ...keys, staffId: mine.ben, day: 3 });
  expect(await out(mine.ana, monday)).toEqual(ok);
  const cover = { shiftId: monday, givesUp: thursday };
  const both = [{ ...cover, staffId: mine.ben }, { shiftId: thursday, staffId: mine.ana }];
  const apply = async (changes: actions.RepairInput["changes"], uncovered: string[] = []) =>
    actions.applyRepair({
      id: crypto.randomUUID(),
      incidentId: (await incident()).id,
      changes,
      uncovered,
      versions: [{ week, version: await version(week) }],
      provenBest: true,
    });
  return { week, monday, thursday, cover, both, apply };
}
const notEveryone = { message: expect.stringContaining("Not everyone has said yes") };

test("two people swap shifts, once they've both agreed to it", async () => {
  const { week, monday, thursday, cover, both, apply } = await couldSwap();
  expect(await say("yes", mine.ben, cover)).toEqual(ok);
  expect((await incident()).answers).toEqual([
    { staffId: mine.ben, shiftId: monday, reply: "yes", givesUp: thursday, overLimits: false },
  ]);
  // Ben agreed to swap, so they can't be left with both.
  expect(await apply([{ shiftId: monday, staffId: mine.ben }])).toMatchObject(no);
  expect(await apply([both[0]])).toMatchObject(no);
  expect(await apply(both)).toMatchObject(notEveryone);
  expect(await say("yes", mine.ana, thursday)).toEqual(ok);
  expect(await apply(both)).toEqual(ok);
  expect(await whoIsOn(week)).toEqual({ [monday]: mine.ben, [thursday]: mine.ana });
  expect(await getOpenRepair()).toBeNull();
});

test("a yes to covering isn't a yes to swapping, until they say so", async () => {
  const { week, monday, thursday, cover, both, apply } = await couldSwap();
  await say("yes", mine.ben, monday);
  await say("yes", mine.ana, thursday);
  expect(await apply(both)).toMatchObject(notEveryone);
  expect(await say("yes", mine.ben, cover)).toEqual(ok);
  expect(await saidSoFar()).toHaveLength(2);
  expect(await apply(both)).toEqual(ok);
  expect(await whoIsOn(week)).toEqual({ [monday]: mine.ben, [thursday]: mine.ana });
  // Saying no doesn't give anything up.
  const again = await couldSwap();
  await say("yes", mine.ben, again.cover);
  expect(await say("no", mine.ben, again.cover)).toEqual(ok);
  expect((await incident()).answers).toMatchObject([{ reply: "no", givesUp: null }]);
});

test("someone can only give up a shift of their own that hasn't started", async () => {
  const { week, monday, thursday } = await couldSwap();
  const [friday, saturday] = await add(week, { staffId: mine.cal, day: 4 }, { staffId: null, day: 5 });
  for (const givesUp of [friday, saturday, monday, crypto.randomUUID()])
    expect([givesUp, await say("yes", mine.ben, { shiftId: monday, givesUp })]).toMatchObject([givesUp, no]);
  // Or one shift for two others.
  const twice = [monday, saturday].map((shiftId) => ({ shiftId, givesUp: thursday }));
  expect(await say("yes", mine.ben, ...twice)).toMatchObject(no);
  await inTransaction(async (db) => {
    for (const table of ["shifts where id", "assignments where shift_id"]) {
      const [name, where] = table.split(" where ");
      await db.query(`update ${name} set during = tstzrange(now() - interval '1 hour', now() + interval '1 hour') where ${where} = $1`, [thursday]);
    }
  });
  expect(await say("yes", mine.ben, { shiftId: monday, givesUp: thursday })).toMatchObject({ message: expect.stringContaining("started") });
  expect(await saidSoFar()).toEqual([]);
});

test("a swap is off if either shift is changed by hand", async () => {
  for (const which of ["monday", "thursday"] as const)
    for (const remove of [false, true]) {
      const { week, cover, ...shifts } = await couldSwap();
      await say("yes", mine.ben, cover);
      await say("yes", mine.ana, shifts.thursday);
      const [spare] = await add(week, { staffId: null, day: 5 });
      await actions.wantCover([spare]);
      await say("yes", mine.cal, spare);
      const before = (await placeOf(week, shifts[which]))!;
      expect(await changeShifts({ week, changes: [{ before, after: remove ? null : { ...before, to: before.to - 60 } }] })).toEqual(ok);
      expect([which, remove, await saidSoFar()]).toEqual([which, remove, [[mine.cal, spare, "yes"]]]);
      await actions.stopLooking([spare]);
      await actions.cancelOut((await incident()).out.map(({ id }) => id));
    }
});

test("nobody owes a shift in return once cover isn't needed", async () => {
  const { week, cover, thursday } = await couldSwap();
  const [tuesday, spare] = await add(week, { staffId: mine.cal, day: 1 }, { staffId: null, day: 5 });
  const [ana] = (await incident()).out;
  // Cal is out on Tuesday too, and Ana says they can do that one.
  await out(mine.cal, tuesday);
  const forCal = [mine.ana, tuesday, "yes"];
  await say("yes", mine.ana, tuesday, thursday);
  await say("yes", mine.ben, cover);
  expect(await actions.cancelOut([ana.id])).toEqual(ok);
  expect(await saidSoFar()).toEqual([forCal]);

  // The same when Ben hasn't answered yet.
  await out(mine.ana, cover.shiftId);
  await say("yes", mine.ana, thursday);
  await actions.cancelOut([(await incident()).out.find(({ staffId }) => staffId === mine.ana)!.id]);
  expect(await saidSoFar()).toEqual([forCal]);

  // Or for an empty shift that can stay empty.
  await actions.wantCover([spare]);
  await say("yes", mine.ben, { shiftId: spare, givesUp: thursday });
  await say("yes", mine.ana, thursday);
  expect(await actions.stopLooking([spare])).toEqual(ok);
  expect(await saidSoFar()).toEqual([forCal]);
});

test("coming back in after one repair leaves what was agreed for the next one alone", async () => {
  const { week, monday, thursday } = await couldSwap();
  const [tuesday] = await add(week, { staffId: mine.cal, day: 1 });
  await out(mine.cal, tuesday);
  await say("yes", mine.ben, monday);
  await say("yes", mine.ana, tuesday);
  const first = await incident();
  const changes = [{ shiftId: monday, staffId: mine.ben }, { shiftId: tuesday, staffId: mine.ana }];
  const versions = [{ week, version: await version(week) }];
  const repair = { id: crypto.randomUUID(), incidentId: first.id, changes, uncovered: [], versions, provenBest: true };
  expect(await actions.applyRepair(repair)).toEqual(ok);

  // Now Ben is out on Thursday, and Ana would do that instead of the Tuesday they took on.
  await out(mine.ben, thursday);
  await say("yes", mine.ana, { shiftId: thursday, givesUp: tuesday });
  const [ana] = first.out.filter(({ staffId }) => staffId === mine.ana);
  expect(await actions.cancelOut([ana.id])).toEqual(ok);
  expect(await saidSoFar()).toEqual([[mine.ana, thursday, "yes"]]);
});

test("a shift someone gave up can be left empty, and isn't theirs to come back to", async () => {
  const { week, monday, thursday, cover, both, apply } = await couldSwap();
  await say("yes", mine.ben, cover);
  const { id } = await incident();
  expect(await apply([both[0]], [thursday])).toEqual(ok);
  expect(await whoIsOn(week)).toEqual({ [monday]: mine.ben, [thursday]: null });
  expect(await getLeftEmpty([id])).toEqual([]);
  expect((await getPastRepairs())[0].steps.at(-1)).toMatchObject({ kind: "left_empty", staffId: null, shiftIds: [thursday] });
});

// ---------- Going past someone's limits ----------

test("someone can cover past their limits, but only if they agreed to exactly that", async () => {
  const week = freshWeek();
  // Ben works the afternoon, so they'd have no rest in between.
  const [morning, afternoon] = await add(week, { staffId: mine.ana, to: 780 }, { staffId: mine.ben, from: 780 });
  await out(mine.ana, morning);
  const { id } = await incident();
  const apply = async (overLimits?: boolean) =>
    actions.applyRepair({
      id: crypto.randomUUID(),
      incidentId: id,
      changes: [{ shiftId: morning, staffId: mine.ben, overLimits }],
      uncovered: [],
      versions: [{ week, version: await version(week) }],
      provenBest: true,
    });
  await say("yes", mine.ben, morning);
  expect(await apply()).toMatchObject(no);
  expect(await apply(true)).toMatchObject(notEveryone);
  expect(await say("yes", mine.ben, { shiftId: morning, overLimits: true })).toEqual(ok);
  expect((await incident()).answers).toMatchObject([{ shiftId: morning, reply: "yes", givesUp: null, overLimits: true }]);
  expect(await apply()).toMatchObject(notEveryone);
  // A no isn't an agreement, and nobody goes past a limit for a shift they're swapping.
  await say("no", mine.ben, { shiftId: morning, overLimits: true });
  expect((await incident()).answers).toMatchObject([{ reply: "no", overLimits: false }]);
  expect(await say("yes", mine.ben, { shiftId: morning, givesUp: afternoon, overLimits: true })).toMatchObject(no);
  await say("yes", mine.ben, { shiftId: morning, overLimits: true });
  expect(await apply(true)).toEqual(ok);
  expect(await whoIsOn(week)).toEqual({ [morning]: mine.ben, [afternoon]: mine.ben });
});

test("agreeing to go past a limit never gets round the other rules", async () => {
  const week = freshWeek();
  const [keys, till] = await add(week, { staffId: mine.ana, skillIds: [mine.keys] }, { staffId: mine.ana, day: 2 });
  await out(mine.ana, keys);
  await out(mine.ana, till);
  const { id } = await incident();
  await say("yes", mine.cal, { shiftId: keys, overLimits: true }, { shiftId: till, overLimits: true });
  const apply = async (shiftId: string, left: string) =>
    actions.applyRepair({
      id: crypto.randomUUID(),
      incidentId: id,
      changes: [{ shiftId, staffId: mine.cal, overLimits: true }],
      uncovered: [left],
      versions: [{ week, version: await version(week) }],
      provenBest: true,
    });
  // Cal doesn't have keys, and is away on Wednesday.
  expect(await apply(keys, till)).toMatchObject(no);
  const wednesday = addDays(week, 2);
  expect(await addTimeAway({ staffId: mine.cal, from: wednesday, to: wednesday })).toMatchObject(ok);
  expect(await apply(till, keys)).toMatchObject(no);
  expect(Object.values(await whoIsOn(week))).toEqual([mine.ana, mine.ana]);
});

// ---------- Changing the rota ----------

test("changes the rota once everyone has said yes, however many times it's asked", async () => {
  const cafe = await monday();
  const repair = await agreedSwap(cafe);
  const { covers: before } = await incident();
  const results = await Promise.all([1, 2, 3].map(() => at(alex, () => actions.applyRepair(repair))));
  expect(results).toEqual([ok, ok, ok]);
  expect(await whoIsOn(cafe.week)).toEqual({ [cafe.open]: mine.ben, [cafe.till]: mine.cal });
  expect(await version(cafe.week)).toBe(repair.versions[0].version + 1);
  expect(await getOpenRepair()).toBeNull();
  expect((await log(repair.incidentId)).slice(-3)).toEqual([
    ["repair_applied", null, null],
    ["cover_applied", mine.ben, cafe.open],
    ["cover_applied", mine.cal, cafe.till],
  ]);
  const [past] = await getPastRepairs();
  expect(past).toMatchObject({ id: repair.incidentId, out: [{ staffId: mine.ana }] });
  expect(past.coveredAt).toBeGreaterThan(past.openedAt);
  // Everyone who covered is further down the list next time.
  await out(mine.ben, cafe.open);
  const { covers } = await incident();
  expect(covers[mine.ben]).toBe((before[mine.ben] ?? 0) + 1);
  expect(covers[mine.ana]).toBe(before[mine.ana]);
});

test("two managers finishing at once only change the rota once", async () => {
  const cafe = await monday();
  const repair = await agreedSwap(cafe);
  const results = await Promise.all(
    [1, 2, 3].map(() => at(alex, () => actions.applyRepair({ ...repair, id: crypto.randomUUID() }))),
  );
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  expect(results.find((result) => !result.ok)).toMatchObject({ message: expect.stringContaining("already") });
  expect(await version(cafe.week)).toBe(repair.versions[0].version + 1);
  expect((await log(repair.incidentId)).filter(([kind]) => kind === "repair_applied")).toHaveLength(1);
});

test("a repair and a change by hand at the same moment can't both win", async () => {
  for (let round = 0; round < 3; round++) {
    const cafe = await monday();
    const repair = await agreedSwap(cafe);
    const place = (await placeOf(cafe.week, cafe.till))!;
    const moved = { ...place, day: 4 };
    const results = await Promise.all([
      at(alex, () => actions.applyRepair(repair)),
      at(alex, () => changeShifts({ week: cafe.week, changes: [{ before: place, after: moved }] })),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await version(cafe.week)).toBe(repair.versions[0].version + 1);
    expect((await whoIsOn(cafe.week))[cafe.till]).toBe(results[0].ok ? mine.cal : mine.ben);
    if (!results[0].ok) await actions.cancelOut((await incident()).out.map(({ id }) => id));
  }
});

test("someone else being out at the same moment is never missed", async () => {
  for (let round = 0; round < 3; round++) {
    const cafe = await monday();
    const [friday] = await add(cafe.week, { staffId: mine.cal, day: 4 });
    const repair = await agreedSwap(cafe);
    const [applied, marked] = await Promise.all([
      at(alex, () => actions.applyRepair(repair)),
      at(alex, () => out(mine.cal, friday)),
    ]);
    expect(marked).toEqual(ok);
    const { out: absent } = await incident();
    expect(absent.map(({ staffId }) => staffId)).toEqual(applied.ok ? [mine.cal] : [mine.ana, mine.cal]);
    expect((await whoIsOn(cafe.week))[cafe.open]).toBe(applied.ok ? mine.ben : mine.ana);
    await actions.cancelOut(absent.map(({ id }) => id));
  }
});

test("a failure halfway leaves everything as it was", async () => {
  const cafe = await monday();
  const repair = await agreedSwap(cafe);
  const everything = async () => [await getRota(cafe.week), await getOpenRepair(), await log(repair.incidentId)];
  const before = await everything();
  for (const step of [
    "delete from assignments", "insert into assignments", "update rota_weeks", "insert into repairs",
    "insert into repair_weeks", "insert into repair_changes", "update incidents", "insert into events",
  ]) {
    breaks.at = new RegExp(step);
    await expect(actions.applyRepair(repair), step).rejects.toThrow("stopped here");
    breaks.at = undefined;
    expect([step, await everything()]).toEqual([step, before]);
  }
  expect(await actions.applyRepair(repair)).toEqual(ok);
});

test("leaves a shift empty when nobody can cover it", async () => {
  const cafe = await monday();
  const [late] = await add(cafe.week, { staffId: mine.ana, skillIds: [mine.keys], day: 1 });
  await out(mine.ana, cafe.open, "week");
  await say("yes", mine.ben, { shiftId: cafe.open, givesUp: cafe.till });
  await say("yes", mine.cal, cafe.till);
  const repair = {
    id: crypto.randomUUID(),
    incidentId: (await incident()).id,
    changes: benIfCal(cafe),
    uncovered: [] as string[],
    versions: [{ week: cafe.week, version: await version(cafe.week) }],
    provenBest: false,
  };
  // The manager has to have seen that it would be empty.
  expect(await actions.applyRepair(repair)).toMatchObject(no);
  expect(await actions.applyRepair({ ...repair, uncovered: [late] })).toEqual(ok);
  expect(await whoIsOn(cafe.week)).toEqual({ [cafe.open]: mine.ben, [cafe.till]: mine.cal, [late]: null });
  const [past] = await getPastRepairs();
  expect(past).toMatchObject({ coveredAt: null, closedAt: expect.any(Number) });
  expect(past.steps.at(-1)).toMatchObject({ kind: "left_empty", shiftIds: [late] });
});

test("someone who comes in after all goes back on a shift that was left empty", async () => {
  const cafe = await monday();
  const [late, last] = await add(
    cafe.week,
    { staffId: mine.ana, skillIds: [mine.keys], day: 1 },
    { staffId: mine.ana, skillIds: [mine.keys], day: 2 },
  );
  await out(mine.ana, cafe.open, "week");
  const { id, out: absent } = await incident();
  const leave = async () => ({
    id: crypto.randomUUID(),
    incidentId: id,
    changes: [],
    uncovered: [cafe.open, late, last],
    versions: [{ week: cafe.week, version: await version(cafe.week) }],
    provenBest: true,
  });
  expect(await actions.applyRepair(await leave())).toEqual(ok);
  expect(await getLeftEmpty([id])).toEqual(
    expect.arrayContaining([cafe.open, late, last].map((shiftId) => ({ staffId: mine.ana, shiftId }))),
  );
  // Since then, Ben took one, and has agreed to another.
  const place = (await placeOf(cafe.week, late))!;
  await changeShifts({ week: cafe.week, changes: [{ before: place, after: { ...place, staffId: mine.ben } }] });
  expect(await actions.wantCover([last])).toEqual(ok);
  expect(await say("yes", mine.ben, last)).toEqual(ok);

  const before = await version(cafe.week);
  expect(await actions.cancelOut(absent.map(({ id }) => id))).toEqual(ok);
  expect(await whoIsOn(cafe.week)).toEqual({
    [cafe.open]: mine.ana,
    [cafe.till]: mine.ben,
    [late]: mine.ben,
    [last]: mine.ana,
  });
  expect(await version(cafe.week)).toBe(before + 1);
  // Nobody is needed for it any more.
  expect(await getOpenRepair()).toBeNull();
  const past = (await getPastRepairs()).find((repair) => repair.id === id)!;
  expect(past.steps.at(-1)).toMatchObject({ kind: "back", staffId: mine.ana });
  expect(past.steps.at(-1)!.shiftIds.toSorted()).toEqual([cafe.open, last].toSorted());
});

test("nobody goes back on a shift if they're already working then", async () => {
  const week = freshWeek();
  const [open] = await add(week, { staffId: mine.ana });
  await out(mine.ana, open);
  const { id, out: absent } = await incident();
  const versions = [{ week, version: await version(week) }];
  await actions.applyRepair({ id: crypto.randomUUID(), incidentId: id, changes: [], uncovered: [open], versions, provenBest: true });
  const [other] = await add(week, { staffId: mine.ana, from: 600, to: 700 });
  expect(await actions.cancelOut(absent.map(({ id }) => id))).toEqual(ok);
  expect(await whoIsOn(week)).toEqual({ [open]: null, [other]: mine.ana });
});

test("finishes once the manager has sorted it out by hand", async () => {
  const cafe = await monday();
  await out(mine.ana, cafe.open);
  const place = (await placeOf(cafe.week, cafe.open))!;
  await changeShifts({ week: cafe.week, changes: [{ before: place, after: { ...place, staffId: null } }] });
  const done = { id: crypto.randomUUID(), incidentId: (await incident()).id, changes: [], uncovered: [], versions: [], provenBest: true };
  expect(await actions.applyRepair(done)).toEqual(ok);
  expect(await getOpenRepair()).toBeNull();
  expect((await getPastRepairs())[0].coveredAt).toEqual(expect.any(Number));
});

test("refuses a repair that isn't right any more", async () => {
  const cafe = await monday();
  const repair = await agreedSwap(cafe);
  const changed = { message: expect.stringContaining("changed since") };
  const [{ version: saved }] = repair.versions;
  expect(await actions.applyRepair({ ...repair, versions: [{ week: cafe.week, version: saved - 1 }] })).toMatchObject(changed);
  expect(await actions.applyRepair({ ...repair, versions: [] })).toMatchObject(changed);
  expect(await actions.applyRepair({ ...repair, changes: [repair.changes[0]] })).toMatchObject(no);
  expect(await actions.applyRepair({ ...repair, changes: repair.changes.toReversed().map(({ shiftId }, i) => ({ shiftId, staffId: repair.changes[i].staffId })) })).toMatchObject(no);
  // Cal is away that day after all, then would be over their hours.
  await addTimeAway({ staffId: mine.cal, from: cafe.week, to: cafe.week });
  expect(await actions.applyRepair(repair)).toMatchObject(changed);
  await inTransaction((db) => db.query("delete from staff_windows where staff_id = $1", [mine.cal]));
  await inTransaction((db) => db.query("update staff set max_week_minutes = 60 where id = $1", [mine.cal]));
  expect(await actions.applyRepair(repair)).toMatchObject(changed);
  await inTransaction((db) => db.query("update staff set max_week_minutes = 2400 where id = $1", [mine.cal]));
  expect(await whoIsOn(cafe.week)).toEqual({ [cafe.open]: mine.ana, [cafe.till]: mine.ben });
  expect(await actions.applyRepair(repair)).toEqual(ok);
});

test("only makes a repair that spans two weeks if both are still the same", async () => {
  const week = freshWeek();
  const next = addDays(week, 7);
  const [sunday] = await add(week, { staffId: mine.ana, day: 6 });
  const [monday] = await add(next, { staffId: mine.ben });
  await out(mine.ana, sunday);
  await out(mine.ben, monday);
  await say("yes", mine.cal, sunday, monday);
  const repair = {
    id: crypto.randomUUID(),
    incidentId: (await incident()).id,
    changes: [sunday, monday].map((shiftId) => ({ shiftId, staffId: mine.cal })),
    uncovered: [],
    versions: [{ week, version: await version(week) }, { week: next, version: await version(next) }],
    provenBest: true,
  };
  await add(next, { staffId: null, day: 5 });
  expect(await actions.applyRepair(repair)).toMatchObject(no);
  repair.versions[1].version++;
  expect(await actions.applyRepair(repair)).toEqual(ok);
  expect([await version(week), await version(next)]).toEqual([2, 3]);
});

// ---------- Empty shifts ----------

/** Empty places on the till, one on each of these days. */
const spares = (week: string, ...days: number[]) => add(week, ...days.map((day) => ({ staffId: null, day })));
const wanted = async () => (await incident()).wanted.map(({ shiftId }) => shiftId);
const put = async (week: string, id: string, staffId: string | null) => {
  const place = (await placeOf(week, id))!;
  expect(await changeShifts({ week, changes: [{ before: place, after: { ...place, staffId } }] })).toEqual(ok);
};

test("finds someone for an empty shift, with nobody out", async () => {
  const { week } = await monday();
  const [spare] = await spares(week, 2);
  // Two managers ask at once, and it only counts once.
  expect(await Promise.all([1, 2].map(() => at(alex, () => actions.wantCover([spare]))))).toEqual([ok, ok]);
  const { id, ...open } = await incident();
  const nine = instantAt(addDays(week, 2), 540, zone);
  expect(open).toMatchObject({
    out: [],
    answers: [],
    wanted: [{ shiftId: spare, skillIds: [mine.till], range: { start: nine, end: nine + 8 * 3_600_000 } }],
  });
  expect(await say("yes", mine.cal, spare)).toEqual(ok);
  const repair = {
    id: crypto.randomUUID(),
    incidentId: id,
    changes: [{ shiftId: spare, staffId: mine.cal }],
    uncovered: [],
    versions: [{ week, version: await version(week) }],
    provenBest: true,
  };
  expect(await actions.applyRepair({ ...repair, changes: [{ shiftId: spare, staffId: mine.ben }] })).toMatchObject(no);
  expect(await actions.applyRepair(repair)).toEqual(ok);
  expect((await whoIsOn(week))[spare]).toBe(mine.cal);
  expect(await getOpenRepair()).toBeNull();
  const [past] = await getPastRepairs();
  expect(past).toMatchObject({ id, out: [], coveredAt: expect.any(Number) });
  expect(past.steps.map(({ kind, shiftIds }) => [kind, shiftIds])).toEqual([
    ["wanted", [spare]],
    ["yes", [spare]],
    ["repair_applied", []],
    ["cover_applied", [spare]],
  ]);
});

test("an empty shift joins a repair that's under way, and has to be dealt with too", async () => {
  const cafe = await monday();
  const repair = await agreedSwap(cafe);
  const [spare] = await spares(cafe.week, 2);
  expect(await actions.wantCover([spare])).toEqual(ok);
  expect(await incident()).toMatchObject({ id: repair.incidentId, out: [{ staffId: mine.ana }], wanted: [{ shiftId: spare }] });
  const now = { ...repair, versions: [{ week: cafe.week, version: await version(cafe.week) }] };
  expect(await actions.applyRepair(now)).toMatchObject({ message: expect.stringContaining("changed since") });
  expect(await actions.applyRepair({ ...now, uncovered: [spare] })).toEqual(ok);
  expect(await whoIsOn(cafe.week)).toEqual({ [cafe.open]: mine.ben, [cafe.till]: mine.cal, [spare]: null });
  const [past] = await getPastRepairs();
  expect(past.coveredAt).toBeNull();
  expect(past.steps.at(-1)).toMatchObject({ kind: "left_empty", shiftIds: [spare] });
});

test("stops looking for someone for an empty shift", async () => {
  const { week, open } = await monday();
  const [one, two] = await spares(week, 2, 3);
  expect(await actions.wantCover([two, one])).toEqual(ok);
  expect(await wanted()).toEqual([one, two]);
  await say("yes", mine.cal, one);
  await say("yes", mine.ben, two);
  expect(await actions.stopLooking([one])).toEqual(ok);
  expect(await wanted()).toEqual([two]);
  expect(await saidSoFar()).toEqual([[mine.ben, two, "yes"]]);
  expect(await actions.stopLooking([one])).toMatchObject(no);
  expect(await actions.stopLooking([one, two])).toMatchObject(no);
  // Whoever is out coming back doesn't end it while a shift is still wanted.
  await out(mine.ana, open);
  await actions.cancelOut((await incident()).out.map(({ id }) => id));
  expect(await wanted()).toEqual([two]);
  expect(await actions.stopLooking([two])).toEqual(ok);
  expect(await getOpenRepair()).toBeNull();
  expect((await getPastRepairs())[0]).toMatchObject({ coveredAt: null, closedAt: expect.any(Number) });
  // And it isn't over while someone is out.
  await actions.wantCover([one]);
  await out(mine.ana, open);
  expect(await actions.stopLooking([one])).toEqual(ok);
  expect(await incident()).toMatchObject({ wanted: [], out: [{ staffId: mine.ana }] });
});

test("filling or removing an empty shift by hand means nobody is needed for it", async () => {
  const { week } = await monday();
  const [one, two, three] = await spares(week, 2, 3, 4);
  await actions.wantCover([one, two]);
  await put(week, one, mine.cal);
  expect(await wanted()).toEqual([two]);
  expect(await changeShifts({ week, changes: [{ before: (await placeOf(week, two))!, after: null }] })).toEqual(ok);
  expect(await getOpenRepair()).toBeNull();
  expect((await getPastRepairs())[0].coveredAt).toBeNull();
  await actions.wantCover([three]);
  // Moving it doesn't fill it.
  const place = (await placeOf(week, three))!;
  await changeShifts({ week, changes: [{ before: place, after: { ...place, day: 5 } }] });
  expect(await wanted()).toEqual([three]);
  await put(week, three, mine.cal);
  expect(await getOpenRepair()).toBeNull();
  expect((await getPastRepairs())[0].coveredAt).toEqual(expect.any(Number));
});

test("only finds someone for a shift that's empty and hasn't started", async () => {
  const { week, open } = await monday();
  const [spare, late] = await spares(week, 2, 3);
  const taken = { message: expect.stringContaining("Someone is on that shift") };
  expect(await actions.wantCover([open])).toMatchObject(taken);
  expect(await actions.wantCover([spare, open])).toMatchObject(taken);
  const move = (id: string, from: string, to: string) =>
    inTransaction((db) =>
      db.query("update shifts set during = tstzrange(now() + $2::interval, now() + $3::interval) where id = $1", [id, from, to]),
    );
  await actions.wantCover([late]);
  await move(spare, "-1 hour", "1 hour");
  expect(await actions.wantCover([spare])).toMatchObject({ message: expect.stringContaining("started") });
  expect(await wanted()).toEqual([late]);
  // Nobody was found before it was over.
  await move(late, "-3 hours", "-1 hour");
  const { id: incidentId } = await incident();
  const done = { id: crypto.randomUUID(), incidentId, changes: [], uncovered: [], versions: [], provenBest: true };
  expect(await actions.applyRepair(done)).toEqual(ok);
  const [past] = await getPastRepairs();
  expect(past.coveredAt).toBeNull();
  expect(past.steps.at(-1)).toMatchObject({ kind: "left_empty", shiftIds: [late] });
});

test("finds cover again for someone who is still down for a shift they're out for", async () => {
  const { week, open } = await monday();
  await out(mine.ana, open, "day");
  const first = await incident();
  // Ana is taken off it, that repair is finished, and then Ana is put back on by hand.
  await put(week, open, null);
  const done = { id: crypto.randomUUID(), incidentId: first.id, changes: [], uncovered: [], versions: [], provenBest: true };
  expect(await actions.applyRepair(done)).toEqual(ok);
  expect(await getOpenRepair()).toBeNull();
  await put(week, open, mine.ana);

  const [spare] = await spares(week, 2);
  expect(await actions.wantCover([open, spare])).toEqual(ok);
  // Asking twice changes nothing.
  expect(await actions.wantCover([open])).toEqual(ok);
  const again = await incident();
  expect(again.id).not.toBe(first.id);
  // Only for that shift, which starts at 7am.
  expect(again.out).toMatchObject([{ staffId: mine.ana, range: { start: instantAt(week, 420, zone) } }]);
  expect(await wanted()).toEqual([spare]);
  expect((await team()).staff.find(({ id }) => id === mine.ana)!.absences).toHaveLength(2);
});

test("finds cover for someone who was put on a shift while they're away", async () => {
  const { week, open, till } = await monday();
  expect(await addTimeAway({ staffId: mine.ana, from: week, to: week })).toMatchObject(ok);
  // Ben can work theirs, so nothing is saved for either.
  expect(await actions.wantCover([open, till])).toMatchObject({ message: expect.stringContaining("Someone is on that shift") });
  expect(await getOpenRepair()).toBeNull();
  expect(await actions.wantCover([open])).toEqual(ok);
  expect(await incident()).toMatchObject({ out: [{ staffId: mine.ana }], wanted: [] });
  // Another team can't ask about it.
  as(priya);
  expect(await actions.wantCover([open])).toMatchObject(no);
  expect(await getOpenRepair()).toBeNull();
});

// ---------- The rest of the app ----------

test("someone who is out counts as away everywhere, until they're back", async () => {
  const cafe = await monday();
  const repair = await agreedSwap(cafe);
  expect(await actions.applyRepair(repair)).toEqual(ok);
  const away = async () => (await team()).staff.find(({ id }) => id === mine.ana)!.absences;
  const [absence] = await away();
  expect(absence).toMatchObject({ id: expect.any(String), during: expect.any(String) });
  // Copying a week leaves out anyone who is away then.
  const next = addDays(cafe.week, 7);
  await add(next, { staffId: mine.ana, day: 1 });
  await out(mine.ana, Object.keys(await whoIsOn(next)).find((id) => ![cafe.open, cafe.till].includes(id))!, "day");
  await actions.cancelOut((await incident()).out.map(({ id }) => id));
  expect(await actions.cancelOut([absence.id])).toEqual(ok);
  expect(await away()).toEqual([]);
  expect(await actions.cancelOut([absence.id])).toMatchObject(no);
});

test("copying a week leaves out anyone marked as out then", async () => {
  const week = freshWeek();
  await add(week, { staffId: mine.ana, day: 1 }, { staffId: mine.ben, day: 1 });
  const next = addDays(week, 7);
  const [other] = await add(next, { staffId: mine.ana, day: 0 });
  await out(mine.ana, other, "week");
  await changeShifts({ week: next, changes: [{ before: (await placeOf(next, other))!, after: null }] });
  expect(await copyLastWeek(next)).toEqual({ ok: true, shifts: 2, empty: 1 });
});

test("removing someone takes them out of the repair", async () => {
  const { week } = await monday();
  const person = async (name: string) => {
    await savePerson({ name, phone: "", email: "", agreed: true, weekHours: 40, skillIds: [mine.till] });
    return (await team()).staff.find(({ display_name }) => display_name === name)!.id;
  };
  const [dev, eve] = [await person("Dev"), await person("Eve")];
  const [shift, second, eves] = await add(
    week,
    { staffId: dev, day: 2 },
    { staffId: mine.ana, day: 3 },
    { staffId: eve, day: 4 },
  );
  await out(dev, shift);
  await out(mine.ana, second);
  // Dev and Eve were going to swap.
  await say("yes", eve, { shiftId: shift, givesUp: eves });
  await say("yes", dev, eves);
  expect(await removePerson(eve)).toEqual(ok);
  expect(await saidSoFar()).toEqual([]);
  expect(await removePerson(dev)).toEqual(ok);
  expect((await incident()).out.map(({ staffId }) => staffId)).toEqual([mine.ana]);
  const left = await person("Fay");
  const [third] = await add(week, { staffId: left, day: 4 });
  await actions.cancelOut((await incident()).out.map(({ id }) => id));
  await out(left, third);
  expect(await removePerson(left)).toEqual(ok);
  expect(await getOpenRepair()).toBeNull();
});

test("the time zone can't change while someone is out", async () => {
  const { open } = await monday();
  await out(mine.ana, open);
  expect(await saveTeam({ ...details, timezone: "Europe/Paris" })).toMatchObject(no);
});

// ---------- Who may do what ----------

test("won't read or touch another team's repair", async () => {
  as(priya);
  const week = freshWeek();
  const [open, till] = await (async () => {
    const places = [
      { staffId: theirs.ana, skillIds: [theirs.keys], from: 420, to: 900 },
      { staffId: theirs.ben, skillIds: [theirs.till], from: 540, to: 1020 },
    ].map((over) => ({ id: crypto.randomUUID(), day: 0, ...over }));
    expect(await changeShifts({ week, changes: places.map((after) => ({ before: null, after })) })).toEqual(ok);
    return places.map(({ id }) => id);
  })();
  await out(theirs.ana, open);
  const [spare, unwanted] = [crypto.randomUUID(), crypto.randomUUID()];
  const empty = { skillIds: [theirs.till], staffId: null, day: 3, from: 540, to: 1020 };
  await changeShifts({ week, changes: [spare, unwanted].map((id) => ({ before: null, after: { id, ...empty } })) });
  expect(await actions.wantCover([spare])).toEqual(ok);
  const { id: incidentId, out: [absence] } = await incident();
  await say("yes", theirs.ben, { shiftId: open, givesUp: till });
  await say("yes", theirs.cal, till);
  const everything = async () => [await getRota(week), await getOpenRepair(), await getPastRepairs(), await team()];
  const before = await everything();
  const repair = {
    id: crypto.randomUUID(),
    incidentId,
    changes: [{ shiftId: open, staffId: theirs.ben, givesUp: till }, { shiftId: till, staffId: theirs.cal }],
    uncovered: [],
    versions: [{ week, version: 1 }],
    provenBest: true,
  };

  as(alex);
  expect(await getOpenRepair()).toBeNull();
  const attempts = () => [
    out(theirs.ben, till),
    out(mine.ben, till),
    actions.cancelOut([absence.id]),
    actions.wantCover([unwanted]),
    actions.stopLooking([spare]),
    actions.saveAnswer({ incidentId, staffId: theirs.ben, asked: [{ shiftId: till }], reply: "no" }),
    actions.takeBack({ incidentId, staffId: theirs.ben, reply: "yes" }),
    actions.startAgain(incidentId),
    actions.applyRepair(repair),
  ];
  for (const attempt of attempts()) expect(await attempt).toMatchObject(no);
  // The same again, while this team has a repair of its own.
  const cafe = await monday();
  await out(mine.ana, cafe.open);
  const own = await incident();
  for (const attempt of attempts()) expect(await attempt).toMatchObject(no);
  expect(await say("yes", theirs.ben, cafe.open)).toMatchObject(no);
  expect(await say("yes", mine.ben, till)).toMatchObject(no);
  expect(await say("yes", mine.ben, { shiftId: cafe.open, givesUp: till })).toMatchObject(no);
  expect(await actions.applyRepair({ ...repair, incidentId: own.id })).toMatchObject(no);
  expect(await actions.applyRepair({ ...repair, incidentId: own.id, changes: [], uncovered: [open] })).toMatchObject(no);
  expect(await incident()).toEqual(own);
  as(priya);
  expect(await everything()).toEqual(before);
});

test("the data API only shows managers their own team's repairs, and saves nothing", async () => {
  const rest = async (path: string, options: RequestInit = {}) => {
    const answer = await fetch(`${backendUrl}/rest/${path}`, {
      ...options,
      headers: { apikey: "hpk_v1.local", authorization: `Bearer ${await getToken()}`, "content-type": "application/json" },
    });
    return { status: answer.status, body: await answer.json().catch(() => null) };
  };
  const cafe = await monday();
  await actions.applyRepair(await agreedSwap(cafe));
  await actions.wantCover(await spares(cafe.week, 2));
  const tables = ["incidents", "absences", "wanted_shifts", "responses", "events", "recent_covers"];
  for (const table of tables) {
    const { body } = await rest(`${table}?select=team_id`);
    expect([table, new Set(body.map(({ team_id }: { team_id: string }) => team_id))]).toEqual([table, new Set([madeTeams[0]])]);
  }
  as(priya);
  for (const table of tables)
    expect([table, await rest(`${table}?select=team_id&team_id=eq.${madeTeams[0]}`)]).toEqual([table, { status: 200, body: [] }]);
  for (const table of tables) {
    const { status } = await rest(table, { method: "POST", body: JSON.stringify({ team_id: madeTeams[1] }) });
    // Nothing can ever be added to a count.
    expect([table, status]).toEqual([table, table === "recent_covers" ? 500 : 403]);
  }
  for (const table of ["repairs", "repair_weeks", "repair_changes"])
    expect([table, (await rest(table)).status]).toEqual([table, 403]);
  const nobody = await fetch(`${backendUrl}/rest/recent_covers`, { headers: { apikey: "hpk_v1.local" } });
  expect(nobody.status).toBe(401);
});

test("refuses anything that isn't what it asked for", async () => {
  const cafe = await monday();
  const repair = await agreedSwap(cafe);
  const { incidentId } = repair;
  const before = [await getRota(cafe.week), await getOpenRepair()];
  const uuid = crypto.randomUUID();
  const answer = { incidentId, staffId: mine.ben, asked: [{ shiftId: cafe.open }], reply: "yes" as const };
  for (const bad of ["", null, undefined, 7, {}, [], ["x"], "x".repeat(300), "'; drop table shifts; --", uuid] as never[]) {
    const calls = [
      actions.markOut(bad),
      ...["staffId", "shiftId", "length"].map((field) =>
        actions.markOut({ staffId: mine.ana, shiftId: cafe.open, length: "day", [field]: bad }),
      ),
      ...[actions.cancelOut, actions.wantCover, actions.stopLooking].flatMap((action) => [action(bad), action([bad])]),
      actions.saveAnswer(bad),
      ...["incidentId", "staffId", "asked", "reply"].map((field) => actions.saveAnswer({ ...answer, [field]: bad })),
      actions.saveAnswer({ ...answer, asked: [{ shiftId: cafe.open }, bad] }),
      actions.saveAnswer({ ...answer, asked: [{ shiftId: bad }] }),
      actions.takeBack(bad),
      ...["incidentId", "staffId", "reply"].map((field) =>
        actions.takeBack({ incidentId, staffId: mine.ben, reply: "yes", [field]: bad }),
      ),
      actions.startAgain(bad),
      actions.applyRepair(bad),
      ...["incidentId", "changes", "versions", "provenBest"].map((field) => actions.applyRepair({ ...repair, [field]: bad })),
      ...(bad === uuid ? [] : [actions.applyRepair({ ...repair, id: bad })]),
      ...(Array.isArray(bad) && !(bad as []).length ? [] : [actions.applyRepair({ ...repair, uncovered: bad })]),
      actions.applyRepair({ ...repair, changes: [bad] }),
      actions.applyRepair({ ...repair, changes: [{ shiftId: bad, staffId: mine.ben }] }),
      actions.applyRepair({ ...repair, changes: [{ shiftId: cafe.open, staffId: bad }] }),
      // Leaving out what's given up is allowed. Anything else has to be a shift.
      ...(bad === undefined
        ? []
        : [
            actions.saveAnswer({ ...answer, asked: [{ shiftId: cafe.open, givesUp: bad }] }),
            actions.applyRepair({ ...repair, changes: [{ ...repair.changes[0], givesUp: bad }, repair.changes[1]] }),
          ]),
      actions.applyRepair({ ...repair, versions: [{ week: bad, version: 1 }] }),
      actions.applyRepair({ ...repair, versions: [{ week: cafe.week, version: bad }] }),
    ];
    for (const [index, result] of (await Promise.all(calls)).entries())
      expect([bad, index, result.ok]).toEqual([bad, index, false]);
  }
  expect([await getRota(cafe.week), await getOpenRepair()]).toEqual(before);
});

test("sends everyone without a login to log in", async () => {
  as(new Map());
  const uuid = crypto.randomUUID();
  for (const call of [
    () => out(uuid, uuid),
    () => actions.cancelOut([uuid]),
    () => actions.wantCover([uuid]),
    () => actions.stopLooking([uuid]),
    () => actions.saveAnswer({ incidentId: uuid, staffId: uuid, asked: [{ shiftId: uuid }], reply: "yes" }),
    () => actions.takeBack({ incidentId: uuid, staffId: uuid, reply: "yes" }),
    () => actions.startAgain(uuid),
    () => actions.applyRepair({ id: uuid, incidentId: uuid, changes: [], uncovered: [], versions: [], provenBest: true }),
    () => getOpenRepair(),
    () => getPastRepairs(),
  ])
    await expect(call()).rejects.toMatchObject({ digest: expect.stringContaining("/login") });
});
