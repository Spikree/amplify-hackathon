import { randomInt } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { logIn, requestPasswordReset, sendConfirmation, signUp } from "@/lib/auth";
import { closeDb, inTransaction } from "@/server/db";
import { confirmedAccount, newEmail, testOrigin, testPassword } from "../local-backend";

vi.mock("@/server/db", async (original) => {
  const real = await original<typeof import("@/server/db")>();
  return { ...real, inTransaction: vi.fn(real.inTransaction) };
});
const request = vi.hoisted(() => ({ headers: {} as Record<string, string> }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(request.headers),
  cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => {} }),
}));

const ok = { ok: true };
const wrong = { ok: false, message: "That email and password don’t match. Check them and try again." };
const wait = (words: string) => ({ ok: false, message: `Too many tries. Try again in ${words}.` });

/** Addresses kept for examples, so they can't be anybody's. */
const newAddress = () => `203.0.${randomInt(256)}.${randomInt(256)}-${randomInt(1e9)}`;
const from = (address?: string) =>
  void (request.headers = { origin: testOrigin, ...(address && { "cloudfront-viewer-address": `${address}:443` }) });
const guess = (email: string) => logIn({ email, password: "not the password" });
const times = <T>(count: number, work: (i: number) => Promise<T>) =>
  Promise.all(Array.from({ length: count }, (_, i) => work(i)));
/** Makes everything that has been counted look older. */
const later = (time: string) =>
  inTransaction((db) =>
    db.query(
      `update tries set counts_until = counts_until - $1::interval,
         blocked_until = blocked_until - $1::interval, forget_at = forget_at - $1::interval`,
      [time],
    ),
  );
/** The login service answers this, and everything else works as usual. */
function answers(status: number, body: object = {}) {
  const real = globalThis.fetch;
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (url, options) =>
    String(url).includes("/auth/") ? new Response(JSON.stringify(body), { status }) : real(url, options),
  );
}

beforeEach(() => from(newAddress()));
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await inTransaction((db) => db.query("delete from tries"));
  await closeDb();
});

test("five wrong passwords make that address wait, for that email only", async () => {
  const email = await confirmedAccount();
  const other = await confirmedAccount();
  for (let i = 0; i < 5; i++) expect(await guess(email)).toEqual(wrong);
  // Even the right password has to wait, or guessing could carry on.
  expect(await logIn({ email, password: testPassword })).toEqual(wait("15 minutes"));
  expect(await logIn({ email: ` ${email.toUpperCase()}`, password: testPassword })).toEqual(wait("15 minutes"));
  expect(await logIn({ email: other, password: testPassword })).toEqual(ok);

  // The manager can still log in from anywhere else.
  const here = request.headers["cloudfront-viewer-address"].slice(0, -4);
  from(newAddress());
  expect(await logIn({ email, password: testPassword })).toEqual(ok);

  from(here);
  await later("14 minutes");
  expect(await guess(email)).toEqual(wait("1 minute"));
  await later("1 minute");
  expect(await logIn({ email, password: testPassword })).toEqual(ok);
});

test("sending many at once doesn't get past the limit", async () => {
  const email = await confirmedAccount();
  const results = await times(20, () => guess(email));
  expect(results.filter(({ ok, ...rest }) => !ok && "message" in rest && rest.message === wrong.message)).toHaveLength(5);
});

test("a right password starts the count again, and wrong ones are forgotten after 15 minutes", async () => {
  const email = await confirmedAccount();
  for (let round = 0; round < 2; round++) {
    await times(4, () => guess(email));
    expect(await logIn({ email, password: testPassword })).toEqual(ok);
  }
  await times(4, () => guess(email));
  await later("15 minutes");
  for (let i = 0; i < 4; i++) expect(await guess(email)).toEqual(wrong);
});

test("thirty wrong passwords for any emails block the address, for longer each time", async () => {
  const email = await confirmedAccount();
  answers(401, { code: "INVALID_EMAIL_OR_PASSWORD" });
  for (const [words, time] of [
    ["15 minutes", "15 minutes"],
    ["1 hour", "1 hour"],
    ["24 hours", "1 day"],
    ["24 hours", "1 day"],
  ]) {
    const results = await times(30, () => guess(newEmail()));
    expect(results).toEqual(results.map(() => wrong));
    expect(await guess(newEmail())).toEqual(wait(words));
    expect(await guess(email)).toEqual(wait(words));
    await later(time);
  }
  // After a quiet day, it starts again from the beginning.
  await later("1 day");
  await times(30, () => guess(newEmail()));
  expect(await guess(newEmail())).toEqual(wait("15 minutes"));
});

test("logging in to your own account doesn't wipe the address's other tries", async () => {
  const email = await confirmedAccount();
  await times(29, () => guess(newEmail()));
  expect(await logIn({ email, password: testPassword })).toEqual(ok);
  expect(await guess(newEmail())).toEqual(wrong);
  expect(await logIn({ email, password: testPassword })).toEqual(wait("15 minutes"));
});

test("our own faults don't count as tries", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const email = newEmail();
  const mocked = answers(500);
  for (let i = 0; i < 6; i++) await guess(email);
  for (let i = 0; i < 21; i++) await requestPasswordReset(email);
  mocked.mockRestore();
  expect(await guess(email)).toEqual(wrong);
  expect(await requestPasswordReset(email)).toEqual(ok);
});

test("one address can ask for twenty emails a day, of any kind", async () => {
  answers(200);
  const ask = [
    () => signUp({ name: "Alex", email: newEmail(), password: testPassword }),
    () => sendConfirmation(newEmail()),
    () => requestPasswordReset(newEmail()),
  ];
  expect(await times(20, (i) => ask[i % 3]())).toEqual(Array(20).fill(ok));
  for (const one of ask) expect(await one()).toEqual(wait("24 hours"));
  // Logging in is counted separately.
  vi.restoreAllMocks();
  expect(await logIn({ email: await confirmedAccount(), password: testPassword })).toEqual(ok);
  from(newAddress());
  expect(await requestPasswordReset(newEmail())).toEqual(ok);
});

test("goes by the address Amplify gives, not one the visitor sends", async () => {
  const email = await confirmedAccount();
  for (let i = 0; i < 5; i++) {
    request.headers["x-forwarded-for"] = newAddress();
    await guess(email);
  }
  request.headers["x-forwarded-for"] = newAddress();
  expect(await guess(email)).toEqual(wait("15 minutes"));
});

test("a home's IPv6 addresses count as one, and the next home's don't", async () => {
  const email = await confirmedAccount();
  const home = `2001:db8:${randomInt(1, 65536).toString(16)}`;
  for (let i = 1; i <= 5; i++) {
    from(`${home}:0:${i}:2:3:4`);
    await guess(email);
  }
  from(`${home}::9`);
  expect(await guess(email)).toEqual(wait("15 minutes"));
  from(`${home}:1::9`);
  expect(await guess(email)).toEqual(wrong);
});

test("keeps no readable email or address, and clears out old rows", async () => {
  const email = newEmail();
  await guess(email);
  const all = () => inTransaction(async (db) => (await db.query("select * from tries")).rows);
  expect((await all()).length).toBeGreaterThan(0);
  const kept = JSON.stringify(await all());
  expect(kept).not.toContain(email);
  expect(kept).not.toContain("203.0.");
  await later("3 days");
  from(newAddress());
  await guess(email);
  expect(await all()).toHaveLength(2);
});

test("nobody gets in uncounted if counting fails", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const email = await confirmedAccount();
  vi.mocked(inTransaction).mockRejectedValueOnce(new Error(`failed for ${email}`));
  expect(await logIn({ email, password: testPassword })).toMatchObject({
    message: expect.stringContaining("on our side"),
  });
  expect(JSON.stringify(logged.mock.calls)).not.toContain(email);
});
