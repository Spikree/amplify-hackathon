import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, inTransaction, type Db } from "@/server/db";
import { backendUrl } from "../local-backend";

const nine = "[2027-01-04 09:00+00, 2027-01-04 17:00+00)";
const noon = "[2027-01-04 12:00+00, 2027-01-04 20:00+00)";
const evening = "[2027-01-04 17:00+00, 2027-01-04 21:00+00)";

const add = async (db: Db, sql: string, values: unknown[]): Promise<string> =>
  (await db.query(`${sql} returning id`, values)).rows[0].id;

/** A team with Ana on the day shift, Ben on an overlapping one, and Cal free. */
async function makeTeam() {
  return inTransaction(async (db) => {
    const team = await add(db, "insert into teams (name) values ($1)", ["Test team"]);
    const skill = await add(db, "insert into skills (team_id, name) values ($1, 'Till')", [team]);
    const week = await add(db, "insert into rota_weeks (team_id, week_start) values ($1, '2027-01-04')", [team]);
    const person = (name: string) =>
      add(db, "insert into staff (team_id, display_name, max_week_minutes) values ($1, $2, 2400)", [team, name]);
    const shift = (during: string) =>
      add(db, "insert into shifts (team_id, rota_week_id, skill_id, during) values ($1, $2, $3, $4)", [team, week, skill, during]);
    const ids = {
      team, skill, week,
      ana: await person("Ana"), ben: await person("Ben"), cal: await person("Cal"),
      day: await shift(nine), late: await shift(noon), close: await shift(evening),
    };
    await assign(db, ids.team, ids.day, ids.ana);
    await assign(db, ids.team, ids.late, ids.ben);
    return ids;
  });
}
const assign = (db: Db, team: string, shift: string, staff: string) =>
  db.query(
    `insert into assignments (shift_id, team_id, staff_id, during)
     select id, team_id, $3, during from shifts where team_id = $1 and id = $2`,
    [team, shift, staff],
  );
const move = (db: Db, shift: string, staff: string) =>
  db.query("update assignments set staff_id = $2 where shift_id = $1", [shift, staff]);
const rota = (team: string) =>
  inTransaction(async (db) =>
    Object.fromEntries(
      (await db.query("select shift_id, staff_id from assignments where team_id = $1", [team])).rows.map(
        (row) => [row.shift_id, row.staff_id],
      ),
    ),
  );

describe("the database", () => {
  let one: Awaited<ReturnType<typeof makeTeam>>;
  let two: typeof one;
  beforeAll(async () => {
    [one, two] = await Promise.all([makeTeam(), makeTeam()]);
  });
  afterAll(async () => {
    // Rotas go first: skills and staff can't be deleted while a shift still uses them.
    await inTransaction(async (db) => {
      for (const table of ["rota_weeks where team_id", "teams where id"])
        await db.query(`delete from ${table} = any($1)`, [[one.team, two.team]]);
    });
    await closeDb();
  });

  it("refuses to double-book someone, and leaves the rota as it was", async () => {
    const before = await rota(one.team);
    await expect(inTransaction((db) => move(db, one.late, one.ana))).rejects.toThrow("no_double_booking");
    expect(await rota(one.team)).toEqual(before);
  });

  it("lets people swap overlapping shifts in one go", async () => {
    await inTransaction(async (db) => {
      await move(db, one.day, one.ben);
      await move(db, one.late, one.ana);
    });
    expect(await rota(one.team)).toEqual({ [one.day]: one.ben, [one.late]: one.ana });
    await inTransaction(async (db) => {
      await move(db, one.day, one.ana);
      await move(db, one.late, one.ben);
    });
  });

  it("undoes everything when a change fails halfway", async () => {
    const before = await rota(one.team);
    await expect(
      inTransaction(async (db) => {
        await move(db, one.day, one.cal);
        await db.query("update rota_weeks set version = version + 1 where id = $1", [one.week]);
        throw new Error("the server stopped here");
      }),
    ).rejects.toThrow("the server stopped here");
    expect(await rota(one.team)).toEqual(before);
    const { rows } = await inTransaction((db) => db.query("select version from rota_weeks where id = $1", [one.week]));
    expect(rows[0].version).toBe(1);
  });

  it("keeps an assignment's times in step with its shift", async () => {
    const failed = inTransaction(async (db) => {
      await assign(db, one.team, one.close, one.ana);
      // Ana finishes at 5pm, so starting this one at 4pm would clash.
      await db.query("update shifts set during = '[2027-01-04 16:00+00, 2027-01-04 21:00+00)' where id = $1", [one.close]);
    });
    await expect(failed).rejects.toThrow("no_double_booking");
  });

  it("never mixes two teams", async () => {
    const mixed = [
      (db: Db) => assign(db, one.team, one.close, two.cal),
      (db: Db) => db.query("insert into staff_skills values ($1, $2, $3)", [one.team, one.ana, two.skill]),
      (db: Db) =>
        db.query("insert into shifts (team_id, rota_week_id, skill_id, during) values ($1, $2, $3, $4)", [
          one.team, two.week, one.skill, nine,
        ]),
    ];
    for (const attempt of mixed) await expect(inTransaction(attempt)).rejects.toThrow("foreign key");
  });

  it("only accepts weeks that start on a Monday", async () => {
    await expect(
      inTransaction((db) => db.query("insert into rota_weeks (team_id, week_start) values ($1, '2027-01-05')", [one.team])),
    ).rejects.toThrow("check constraint");
  });

  it("never lets the log be changed", async () => {
    for (const change of ["update events set kind = 'x'", "delete from events", "truncate events"])
      await expect(
        inTransaction(async (db) => {
          await db.query("insert into events (team_id, actor, kind) values ($1, 'system', 'test')", [randomUUID()]);
          await db.query(change);
        }),
      ).rejects.toThrow("events cannot be changed");
  });

  it("starts a team on 11 hours' rest and 48 hours a week, and refuses impossible limits", async () => {
    const { team } = one;
    const limits = await inTransaction((db) =>
      db.query("select min_rest_minutes, max_week_minutes from teams where id = $1", [team]),
    );
    expect(limits.rows).toEqual([{ min_rest_minutes: 660, max_week_minutes: 2880 }]);
    for (const minutes of [-1, 10081])
      await expect(
        inTransaction((db) =>
          db.query("update teams set max_week_minutes = $2 where id = $1", [team, minutes]),
        ),
      ).rejects.toMatchObject({ code: "23514" });
  });

  it("gives the public Data API nothing without a login", async () => {
    const { rows } = await inTransaction((db) =>
      db.query("select tablename, rowsecurity from pg_tables where schemaname = 'public'"),
    );
    expect(rows).toHaveLength(17);
    for (const { tablename, rowsecurity } of rows) {
      expect(rowsecurity, tablename).toBe(true);
      const answer = await fetch(`${backendUrl}/rest/${tablename}`, { headers: { apikey: "hpk_v1.local" } });
      expect(answer.status, tablename).toBe(401);
      expect((await answer.json()).code, tablename).toBe("42501");
    }
  });
});
