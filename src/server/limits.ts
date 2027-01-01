import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import type { Answer } from "./auth";
import { backend } from "./backend";
import { inTransaction, type Db } from "./db";

/**
 * Makes an internet address wait if it keeps guessing passwords or asking for emails. Amplify has
 * limits of its own, but it sees all of our visitors as one address: our server's.
 * Nothing here counts against an account, so nobody can lock a manager out from somewhere else.
 */
type Limit = {
  /** How many tries there are before the wait starts. */
  most: number;
  /** How long those tries are remembered for. */
  within: string;
  /** How long the wait is the first time, the second time, and so on. The last one repeats. */
  waits: string[];
};

const wrongPasswords: Limit = { most: 30, within: "15 minutes", waits: ["15 minutes", "1 hour", "1 day"] };
const wrongPasswordsForOneEmail: Limit = { most: 5, within: "15 minutes", waits: ["15 minutes"] };
/** Amplify only sends 100 of these a day, for everyone together. */
const emails: Limit = { most: 20, within: "1 day", waits: ["1 day"] };

type Counted = { key: Buffer; limit: Limit };
/** `seconds` is how long they still have to wait. */
export type Wait = { ok: false; code: "WAIT"; seconds: number };

// ---------- Helpers: only used in this file ----------

/**
 * Where a visitor is, or null on a computer with no Amplify in front. Amplify sets this header
 * itself. Visitors can put anything they like in `x-forwarded-for`, so never use that one.
 * Used by: limitLogin, limitEmails.
 */
async function visitorAddress() {
  const sent = (await headers()).get("cloudfront-viewer-address");
  if (!sent) {
    if (backend().url.startsWith("https:")) console.error("No visitor address, so nothing is limited.");
    return null;
  }
  const address = sent.slice(0, sent.lastIndexOf(":")); // The rest is the port.
  if (!address.includes(":")) return address;
  // One home or phone has a huge number of IPv6 addresses, which all start with the same four parts.
  const [start, end] = address.split("::").map((half) => (half ? half.split(":") : []));
  const zeros = end ? Array<string>(Math.max(0, 8 - start.length - end.length)).fill("0") : [];
  return [...start, ...zeros, ...(end ?? [])].slice(0, 4).map((part) => parseInt(part, 16)).join(":");
}

/** A scrambled name for what is being counted. Used by: limitLogin, limitEmails. */
const keyFor = (...parts: string[]) => createHash("sha256").update(JSON.stringify(parts)).digest();

/**
 * Counts one try, or says how long is left to wait. It's counted before we know if the password is
 * right, so sending lots at once can't get past the limit.
 * Used by: limited.
 */
async function countTry(db: Db, counted: Counted[]): Promise<Wait | null> {
  await db.query(
    `delete from tries where key in (
       select key from tries where forget_at < now() for update skip locked
     )`,
  );
  const rows = [];
  // Always in the same order, so two requests can't each wait for the other.
  for (const { key } of counted) {
    const { rows: found } = await db.query(
      // Changes nothing if it's already there, but makes other requests wait for this one.
      `insert into tries (key) values ($1) on conflict (key) do update set key = excluded.key
       returning count, blocks, counts_until <= now() or blocked_until <= now() as over,
         extract(epoch from blocked_until - now())::float as seconds`,
      [key],
    );
    if (found[0].seconds > 0) return { ok: false, code: "WAIT", seconds: found[0].seconds };
    rows.push(found[0]);
  }
  for (const [i, { key, limit }] of counted.entries()) {
    const { over, blocks } = rows[i];
    const count = over ? 1 : rows[i].count + 1;
    const wait = count < limit.most ? null : limit.waits[Math.min(blocks, limit.waits.length - 1)];
    await db.query(
      `update tries set count = $2,
         counts_until = case when $3 then now() + $4::interval else counts_until end,
         blocked_until = now() + $5::interval,
         blocks = $6,
         forget_at = now() + coalesce($5::interval, $4::interval) + interval '1 day'
       where key = $1`,
      [key, count, Boolean(over), limit.within, wait, wait ? blocks + 1 : blocks],
    );
  }
  return null;
}

/** Takes back a try that shouldn't count, and the wait if it caused one. Used by: limited. */
const uncountTry = (db: Db, { key }: Counted) =>
  db.query(
    `update tries set count = greatest(count - 1, 0), blocked_until = null,
       blocks = blocks - case when blocked_until > now() then 1 else 0 end
     where key = $1`,
    [key],
  );

/**
 * Counts a try, then does the work unless they have to wait.
 * Used by: limitLogin, limitEmails.
 */
async function limited(
  counted: Counted[],
  work: () => Promise<Answer>,
  /** What to put right once we know the answer. */
  settle: (db: Db, answer: Answer) => Promise<unknown>,
): Promise<Answer | Wait> {
  try {
    const wait = await inTransaction((db) => countTry(db, counted));
    if (wait) return wait;
  } catch (error) {
    // Nobody gets to guess without being counted.
    console.error("Can't count tries:", error instanceof Error ? error.name : "unknown");
    return { ok: false, code: "UNREACHABLE" };
  }
  const answer = await work();
  // If this fails, the try stays counted, but the answer is still right.
  await inTransaction((db) => settle(db, answer)).catch(() => console.error("Can't take back a try."));
  return answer;
}

// ---------- Main functions: used by lib/auth.ts ----------

/** Checks a password, unless this address has got too many wrong. */
export async function limitLogin(email: string, work: () => Promise<Answer>) {
  const address = await visitorAddress();
  if (!address) return work();
  const all: Counted = { key: keyFor("passwords", address), limit: wrongPasswords };
  const one: Counted = {
    key: keyFor("passwords", address, email.toLowerCase()),
    limit: wrongPasswordsForOneEmail,
  };
  return limited([all, one], work, async (db, answer) => {
    // Someone who hasn't confirmed their email is sent another one each time, so that counts too.
    if (!answer.ok && ["INVALID_EMAIL_OR_PASSWORD", "EMAIL_NOT_VERIFIED"].includes(answer.code)) return;
    await uncountTry(db, all);
    if (answer.ok) await db.query("delete from tries where key = $1", [one.key]);
    else await uncountTry(db, one);
  });
}

/** Sends an email, unless this address has asked for too many. */
export async function limitEmails(work: () => Promise<Answer>) {
  const address = await visitorAddress();
  if (!address) return work();
  const all: Counted = { key: keyFor("emails", address), limit: emails };
  return limited([all], work, async (db, answer) => {
    if (!answer.ok) await uncountTry(db, all);
  });
}
