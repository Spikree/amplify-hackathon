import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as actions from "@/lib/team";
import { getToken } from "@/server/auth";
import { closeDb, inTransaction } from "@/server/db";
import { findInvite, getTeam, getTeamManagers, INVITE_COOKIE, type Team } from "@/server/team";
import { backendUrl } from "../local-backend";
import { as, at, newManager, type Jar } from "./fakeNext";

vi.mock("next/headers", () => import("./fakeNext"));
vi.mock("next/cache", () => import("./fakeNext"));

const details = { name: "Corner Cafe", timezone: "Europe/London", restHours: 11, weekHours: 48 };
const ana = { name: "Ana", phone: "07700 900123", email: "ana@example.com", agreed: true, weekHours: 37.5, skillIds: [] };
const nobody: Jar = new Map();
let alex: Jar, priya: Jar, sam: Jar;

const team = async () => (await getTeam()) as Team;
const madeTeams: string[] = [];
async function start(jar: Jar, name: string) {
  as(jar);
  expect(await actions.createTeam({ ...details, name })).toEqual({ ok: true });
  madeTeams.push((await team()).id);
}

beforeAll(async () => {
  alex = await newManager("Alex");
  priya = await newManager("Priya");
  sam = await newManager("Sam");
  await start(alex, "Corner Cafe");
  await start(priya, "Warehouse");
  await actions.addSkill("Forklift");
  await actions.savePerson({ ...ana, name: "Ben", skillIds: [(await team()).skills[0].id] });
});
beforeEach(() => as(alex));
afterAll(async () => {
  await inTransaction((db) => db.query("delete from teams where id = any($1)", [madeTeams]));
  await closeDb();
});

test("a new team starts with its details and one manager", async () => {
  expect(await team()).toMatchObject({
    name: "Corner Cafe",
    timezone: "Europe/London",
    min_rest_minutes: 660,
    max_week_minutes: 2880,
  });
  expect(await getTeamManagers()).toMatchObject([{ name: "Alex" }]);
  expect(await actions.createTeam(details)).toMatchObject({
    message: expect.stringContaining("already run a team"),
  });
});

test("the database only shows managers their own team, whatever they ask for", async () => {
  const rest = async (path: string, options: RequestInit = {}) => {
    const answer = await fetch(`${backendUrl}/rest/${path}`, {
      ...options,
      headers: {
        apikey: "hpk_v1.local",
        authorization: `Bearer ${await getToken()}`,
        "content-type": "application/json",
      },
    });
    return { status: answer.status, body: await answer.json().catch(() => null) };
  };
  as(priya);
  const theirs = await team();
  as(alex);
  const mine = (await team()).id;
  expect((await rest("teams?select=id")).body).toEqual([{ id: mine }]);
  expect((await rest(`teams?select=id&id=eq.${theirs.id}`)).body).toEqual([]);
  for (const table of ["staff", "skills", "staff_skills", "team_managers", "team_invites"]) {
    const { status, body } = await rest(`${table}?select=team_id&team_id=eq.${theirs.id}`);
    expect([table, status, body]).toEqual([table, 200, []]);
  }
  // Scrambled links are never readable, and nobody can save anything this way.
  expect((await rest("staff?select=link_token_hash")).status).toBe(403);
  expect((await rest("team_invites?select=token_hash")).status).toBe(403);
  for (const [method, path, body] of [
    ["POST", "skills", { team_id: mine, name: "Sneaky" }],
    ["PATCH", `teams?id=eq.${mine}`, { name: "Sneaky" }],
    ["DELETE", `teams?id=eq.${mine}`, undefined],
  ] as const)
    expect((await rest(path, { method, body: JSON.stringify(body) })).status).toBe(403);
  // Tables the app doesn't read this way yet stay shut.
  expect((await rest("repairs?select=id")).status).toBe(403);
});

test("adds, renames and removes skills", async () => {
  expect(await actions.addSkill("  Till ")).toEqual({ ok: true });
  expect(await actions.addSkill("till")).toMatchObject({ message: "You already have that skill." });
  const { id } = (await team()).skills[0];
  expect(await actions.renameSkill(id, "Counter")).toEqual({ ok: true });
  expect((await team()).skills).toEqual([{ id, name: "Counter" }]);
  expect(await actions.removeSkill(id)).toEqual({ ok: true });
  expect((await team()).skills).toEqual([]);
});

test("adds, changes and removes staff", async () => {
  await actions.addSkill("Keys");
  const [keys] = (await team()).skills;
  expect(await actions.savePerson({ ...ana, skillIds: [keys.id, keys.id] })).toEqual({ ok: true });
  const [added] = (await team()).staff;
  expect(added).toMatchObject({
    display_name: "Ana",
    phone: "07700 900123",
    email: "ana@example.com",
    max_week_minutes: 2250,
    staff_skills: [{ skill_id: keys.id }],
  });

  // Contact details can be saved without the tick, or left out.
  expect(
    await actions.savePerson({ ...ana, id: added.id, agreed: false, email: "" }),
  ).toEqual({ ok: true });
  expect((await team()).staff[0]).toMatchObject({
    phone: "07700 900123",
    email: null,
    contact_agreed_at: null,
  });
  expect(await actions.savePerson({ ...ana, id: added.id })).toEqual({ ok: true });
  const { contact_agreed_at: agreedAt } = (await team()).staff[0];

  const change = { ...ana, id: added.id, name: "Ana B" };
  expect(await actions.savePerson(change)).toEqual({ ok: true });
  const [changed] = (await team()).staff;
  expect(changed).toMatchObject({ display_name: "Ana B", staff_skills: [] });
  expect(changed.contact_agreed_at).toBe(agreedAt);

  expect(await actions.removePerson(added.id)).toEqual({ ok: true });
  expect((await team()).staff).toEqual([]);
  expect(await actions.savePerson(change)).toMatchObject({ ok: false });
  const { rows } = await inTransaction((db) =>
    db.query("select * from staff where id = $1", [added.id]),
  );
  expect(rows[0]).toMatchObject({ display_name: "Removed", phone: null, email: null, contact_agreed_at: null });
});

test("won't touch another team's skills, staff, invites or managers", async () => {
  as(priya);
  await actions.createInvite();
  const before = await team();
  const [boss] = await getTeamManagers();
  as(alex);
  const refused = { ok: false };
  const skillIds = [before.skills[0].id];
  expect(await actions.renameSkill(skillIds[0], "Mine")).toMatchObject(refused);
  expect(await actions.removeSkill(skillIds[0])).toMatchObject(refused);
  expect(await actions.savePerson({ ...ana, id: before.staff[0].id })).toMatchObject(refused);
  expect(await actions.savePerson({ ...ana, skillIds })).toMatchObject(refused);
  expect(await actions.removePerson(before.staff[0].id)).toMatchObject(refused);
  expect(await actions.cancelInvite(before.team_invites[0].id)).toMatchObject(refused);
  expect(await actions.removeManager(boss.user_id)).toMatchObject(refused);
  // The refused person wasn't half saved either.
  expect((await team()).staff).toEqual([]);
  as(priya);
  expect(await team()).toEqual(before);
});

test("refuses bad input", async () => {
  const before = await team();
  const junk = [undefined, null, 7, {}, [], "", "   ", "a".repeat(81)] as never[];
  const uuid = crypto.randomUUID();
  for (const bad of junk) {
    const calls = [
      actions.createTeam(bad),
      actions.saveTeam(bad),
      actions.saveTeam({ ...details, name: bad }),
      actions.saveTeam({ ...details, timezone: bad }),
      actions.addSkill(bad),
      actions.renameSkill(bad, "Till"),
      actions.renameSkill(uuid, bad),
      actions.removeSkill(bad),
      actions.savePerson(bad),
      actions.savePerson({ ...ana, name: bad }),
      actions.savePerson({ ...ana, skillIds: [bad] }),
      actions.removePerson(bad),
      actions.cancelInvite(bad),
      actions.removeManager(bad),
      actions.joinTeam(bad),
    ];
    for (const result of await Promise.all(calls)) expect(result).toMatchObject({ ok: false });
  }
  for (const bad of [-1, 169, NaN, Infinity, "8", null] as never[]) {
    expect(await actions.saveTeam({ ...details, weekHours: bad })).toMatchObject({ ok: false });
    expect(await actions.saveTeam({ ...details, restHours: bad })).toMatchObject({ ok: false });
    expect(await actions.savePerson({ ...ana, weekHours: bad })).toMatchObject({ ok: false });
  }
  expect(await actions.savePerson({ ...ana, phone: "call me" })).toMatchObject({ ok: false });
  expect(await actions.savePerson({ ...ana, email: "not an email" })).toMatchObject({ ok: false });
  expect(await team()).toEqual(before);
});

test("sends everyone without a login to log in", async () => {
  as(nobody);
  const uuid = crypto.randomUUID();
  for (const call of [
    () => actions.createTeam(details),
    () => actions.saveTeam(details),
    () => actions.addSkill("Till"),
    () => actions.renameSkill(uuid, "Till"),
    () => actions.removeSkill(uuid),
    () => actions.savePerson(ana),
    () => actions.removePerson(uuid),
    () => actions.createInvite(),
    () => actions.cancelInvite(uuid),
    () => actions.removeManager("someone"),
    () => actions.joinTeam("a".repeat(43)),
    () => getTeam(),
    () => getTeamManagers(),
  ])
    await expect(call()).rejects.toMatchObject({ digest: expect.stringContaining("/login") });
});

test("invites work once, and a team always keeps a manager", async () => {
  const invite = async () => {
    const result = await actions.createInvite();
    if (!result.ok) throw new Error(result.message);
    return result.token;
  };
  const joined = { digest: expect.stringContaining("/app") };
  const [me] = await getTeamManagers();
  expect(await actions.removeManager(me.user_id)).toMatchObject({
    message: expect.stringContaining("only manager"),
  });

  const token = await invite();
  expect(await findInvite(token)).toEqual({ team: "Corner Cafe" });
  as(priya);
  expect(await actions.joinTeam(token)).toMatchObject({
    message: expect.stringContaining("already run a team"),
  });
  as(sam);
  sam.set(INVITE_COOKIE, token);
  await expect(actions.joinTeam(token)).rejects.toMatchObject(joined);
  expect(sam.has(INVITE_COOKIE)).toBe(false);
  expect((await team()).name).toBe("Corner Cafe");
  expect(await findInvite(token)).toBeNull();
  as(alex);
  expect(await actions.joinTeam(token)).toMatchObject({ ok: false });

  // Someone who is removed can't come back with a link they made earlier.
  as(sam);
  const kept = await invite();
  const samId = (await getTeamManagers()).find(({ name }) => name === "Sam")!.user_id;
  as(alex);
  expect(await actions.removeManager(samId)).toEqual({ ok: true });
  as(sam);
  expect(await getTeam()).toBeNull();
  expect(await actions.joinTeam(kept)).toMatchObject({ ok: false });
  expect(await actions.addSkill("Till")).toMatchObject({ ok: false });

  as(alex);
  const late = await invite();
  await inTransaction((db) =>
    db.query("update team_invites set expires_at = now() - interval '1 second' where team_id = $1", [
      madeTeams[0],
    ]),
  );
  expect(await findInvite(late)).toBeNull();
  expect((await team()).team_invites).toEqual([]);
  as(sam);
  expect(await actions.joinTeam(late)).toMatchObject({ ok: false });
});

test("opening an invite says who it's for, and nothing about the team to anyone without it", async () => {
  const { token } = (await actions.createInvite()) as { token: string };
  const closed = { team: null, runs: null };
  as(nobody);
  expect(await actions.openInvite(token)).toEqual({ team: "Corner Cafe", email: null, runs: null });
  for (const bad of ["", "a".repeat(43), `${token}a`, "' or true --", null, { token }] as string[])
    expect(await actions.openInvite(bad)).toEqual({ ...closed, email: null });
  // Sam has an account but no team. Priya already runs one.
  as(sam);
  expect(await actions.openInvite(token)).toEqual({
    team: "Corner Cafe",
    email: expect.stringContaining("@"),
    runs: null,
  });
  as(priya);
  expect(await actions.openInvite(token)).toMatchObject({ team: "Corner Cafe", runs: "Warehouse" });
  expect(await actions.openInvite("nonsense")).toMatchObject(closed);
  // Looking doesn't use it up, but cancelling it does.
  as(alex);
  for (const { id } of (await team()).team_invites) await actions.cancelInvite(id);
  as(nobody);
  expect(await actions.openInvite(token)).toMatchObject(closed);
});

test("two managers removing each other at once still leaves one", async () => {
  const result = await actions.createInvite();
  as(sam);
  await actions.joinTeam((result as { token: string }).token).catch(() => {});
  const ids = Object.fromEntries((await getTeamManagers()).map((m) => [m.name, m.user_id]));
  const results = await Promise.all([
    at(alex, () => actions.removeManager(ids.Sam)),
    at(sam, () => actions.removeManager(ids.Alex)),
  ]);
  expect(results.filter(({ ok }) => ok)).toHaveLength(1);
  const { rowCount } = await inTransaction((db) =>
    db.query("select 1 from team_managers where team_id = $1", [madeTeams[0]]),
  );
  expect(rowCount).toBe(1);
});
