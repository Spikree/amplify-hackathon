import "server-only";
import { createServerAuth } from "@aws-amplifygen3/auth-js/server";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { cache } from "react";

/**
 * Login runs on our server, so the session lives in a cookie that page scripts can't read.
 * The backend decides who is logged in. This file only carries the cookie back and forth.
 */
export type Manager = { id: string; name: string; email: string };
export type Answer = { ok: true } | { ok: false; code: string };

/** The full name differs between this computer and a deployed site, so match the end of it. */
const COOKIE_NAME = "amplifygen3.session_token";
/** The backend ends a session after 7 days without use, so this only has to outlast that. */
const COOKIE_DAYS = 30;
/** How long to wait for a sleeping database, which wakes within a few seconds. */
const WAKE_MS = 20_000;
/** How long to wait for any one answer. */
const REQUEST_MS = 10_000;

/** The backend's address and public key. Used by: post, cookieOptions, getManager. */
function backend() {
  const url = process.env.AMPLIFY_BACKEND_URL;
  const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("No backend. Start the app with `aws amplifygen3 local run`.");
  return { url, key };
}

/** Pauses for a moment. Used by: post. */
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** How long a busy backend asks us to wait, up to 5 seconds. Used by: post. */
const pauseFor = (response: Response) =>
  Math.min(Number(response.headers.get("retry-after")) || 1, 5) * 1000;

/**
 * The only requests other files may send. None of them touch the session.
 * Used by: post, tryPost, askBackend.
 */
type SafePath =
  | "sign-up/email"
  | "send-verification-email"
  | "request-password-reset"
  | "reset-password";

/** Sends a request, and tries again while the database wakes up. Used by: tryPost, endSession. */
async function post(path: SafePath | "sign-in/email" | "sign-out", body: object, cookie?: string) {
  const { url, key } = backend();
  const send = () =>
    fetch(`${url}/auth/${path}`, {
      method: "POST",
      headers: {
        apikey: key,
        "content-type": "application/json",
        origin: new URL(url).origin,
        ...(cookie && { cookie }),
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_MS),
    });

  const giveUp = Date.now() + WAKE_MS;
  let response = await send();
  // 503 means the database is still waking up, and nothing was done.
  while (response.status === 503 && Date.now() + pauseFor(response) <= giveUp) {
    await wait(pauseFor(response));
    response = await send();
  }
  return response;
}

/**
 * Like `post`, but gives nothing back if the backend is down or too slow.
 * Used by: askBackend, startSession.
 */
async function tryPost(path: SafePath | "sign-in/email", body: object) {
  try {
    return await post(path, body);
  } catch (error) {
    // Only the kind of error: the rest could hold personal details.
    console.error("Can't reach the login service:", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

/** Turns the backend's reply into our own short answer. Used by: askBackend, startSession. */
async function readAnswer(response: Response): Promise<Answer> {
  if (response.ok) return { ok: true };
  if (response.status === 429) return { ok: false, code: "TOO_MANY_TRIES" };
  const { code } = (await response.json().catch(() => ({}))) as { code?: unknown };
  return { ok: false, code: typeof code === "string" ? code : `HTTP_${response.status}` };
}

/** The answer when the backend can't be reached. Used by: askBackend, startSession. */
const unreachable: Answer = { ok: false, code: "UNREACHABLE" };

/** This visitor's session cookie, if they have one. Used by: endSession, getManager. */
const sessionCookie = async () =>
  (await cookies()).getAll().find(({ name, value }) => name.endsWith(COOKIE_NAME) && value);

/** The safety settings for the session cookie. Used by: startSession, endSession. */
const cookieOptions = (name: string) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  // HTTPS only, except on this computer, where the site has no HTTPS.
  // Browsers refuse a cookie named `__Host-` or `__Secure-` without it.
  secure: name.startsWith("__") || backend().url.startsWith("https:"),
});

// ---------- Main functions: used by the rest of the app ----------

/** Sends one request that doesn't touch the session. */
export async function askBackend(path: SafePath, body: object): Promise<Answer> {
  const response = await tryPost(path, body);
  return response ? readAnswer(response) : unreachable;
}

/** Logs in, and saves the session in a cookie. */
export async function startSession(body: {
  email: string;
  password: string;
  callbackURL: string;
}): Promise<Answer> {
  const response = await tryPost("sign-in/email", body);
  if (!response) return unreachable;
  if (!response.ok) return readAnswer(response);
  // Next.js reads the cookies for us, and leaves out any it can't decode.
  // A deployed backend also sends empty ones, to clear out old cookies.
  const session = new NextResponse(null, { headers: response.headers }).cookies
    .getAll()
    .find(({ name, value }) => name.endsWith(COOKIE_NAME) && value);
  if (session) {
    (await cookies()).set(session.name, session.value, {
      ...cookieOptions(session.name),
      maxAge: COOKIE_DAYS * 24 * 60 * 60,
    });
    return { ok: true };
  }
  return { ok: false, code: "NO_SESSION_COOKIE" };
}

/** Logs out, here and on the backend. */
export async function endSession() {
  const cookie = await sessionCookie();
  if (!cookie) return;
  try {
    await post("sign-out", {}, `${cookie.name}=${encodeURIComponent(cookie.value)}`);
  } finally {
    // Even if the backend can't be reached, this device is logged out.
    (await cookies()).set(cookie.name, "", { ...cookieOptions(cookie.name), maxAge: 0 });
  }
}

/** Whoever is logged in, checked with the backend. Asked at most once per request. */
export const getManager = cache(async (): Promise<Manager | null> => {
  // Needed even with cookies(): Next.js can prepare this page early with the cookies already known,
  // and the login library reads the clock, which logs an error.
  await io();
  if (!(await sessionCookie())) return null;
  const { url, key } = backend();
  const auth = createServerAuth({
    baseUrl: `${url}/auth`,
    publishableKey: key,
    cookies: await cookies(),
  });
  const { data, error } = await auth.getUser();
  // "Can't reach the backend" isn't the same as "logged out", so don't send them to log in.
  if (error && (!error.status || error.status >= 500)) throw new Error("Can't check the login.");
  const user = data?.user;
  if (!user?.emailVerified) return null;
  return { id: user.id, name: user.name ?? "", email: user.email ?? "" };
});

/** For anything only a manager may see or do. Call it in every page and every action. */
export async function requireManager(): Promise<Manager> {
  return (await getManager()) ?? redirect("/login");
}
