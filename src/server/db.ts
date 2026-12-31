import "server-only";
import { createDatabaseConnector } from "@aws-amplifygen3/db-js";
import pg from "pg";

/**
 * This login skips row level security, so the database won't stop one team reading another.
 * Every query must check the team itself.
 */
export type Db = Pick<pg.PoolClient, "query">;

let pool: Promise<pg.Pool> | undefined;

async function openPool() {
  const opened = new pg.Pool(await createDatabaseConnector().pgConfig());
  // The database closes idle connections when it sleeps. Without this, that would crash the server.
  opened.on("error", () => {});
  return opened;
}

function connect() {
  pool ??= openPool().catch((error) => {
    pool = undefined; // Try again next time, rather than failing until a restart.
    throw error;
  });
  return pool;
}

/** Runs `work` so that either all of its changes are saved or none are. */
export async function inTransaction<T>(work: (db: Db) => Promise<T>): Promise<T> {
  const client = await (await connect()).connect();
  let broken: Error | undefined;
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch((failure: Error) => (broken = failure));
    throw error;
  } finally {
    client.release(broken);
  }
}

/** Closes every connection. Only tests need this. */
export async function closeDb() {
  const open = pool;
  pool = undefined;
  await (await open)?.end();
}
