import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  logIn,
  logOut,
  requestPasswordReset,
  resetPassword,
  sendConfirmation,
  signUp,
} from "@/lib/auth";
import { getManager, requireManager } from "@/server/auth";
import { emailsTo, newEmail } from "../local-backend";

const request = vi.hoisted(() => ({
  origin: "http://localhost:3123" as string | null,
  cookies: new Map<string, { value: string; options?: Record<string, unknown> }>(),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(request.origin ? { origin: request.origin } : {}),
  cookies: async () => ({
    getAll: () => [...request.cookies].map(([name, { value }]) => ({ name, value })),
    get: (name: string) => {
      const cookie = request.cookies.get(name);
      return cookie && { name, value: cookie.value };
    },
    set: (name: string, value: string, options: Record<string, unknown>) =>
      request.cookies.set(name, { value, options }),
  }),
}));

const password = "correct horse";
const reply = (status: number, body: object = {}, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

beforeEach(() => {
  request.origin = "http://localhost:3123";
  request.cookies.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("refuses bad input without asking the backend", async () => {
  const fetched = vi.spyOn(globalThis, "fetch");
  const email = newEmail();
  // Anyone can call these with anything, whatever the types say.
  const junk = [undefined, null, 7, {}, [], "", "   ", "no-at-sign", `${"a".repeat(260)}@b.co`];
  for (const bad of junk as string[]) {
    expect(await signUp({ name: "Alex", email: bad, password })).toMatchObject({ ok: false });
    expect(await logIn({ email: bad, password })).toMatchObject({ ok: false });
    expect(await sendConfirmation(bad)).toMatchObject({ ok: false });
    expect(await requestPasswordReset(bad)).toMatchObject({ ok: false });
  }
  for (const bad of [undefined, null, 7, {}, []] as unknown as string[]) {
    expect(await signUp({ name: bad, email, password })).toMatchObject({ ok: false });
    expect(await signUp({ name: "Alex", email, password: bad })).toMatchObject({ ok: false });
    expect(await logIn({ email, password: bad })).toMatchObject({ ok: false });
    expect(await resetPassword({ token: bad, password })).toMatchObject({ ok: false });
    expect(await resetPassword({ token: "abc", password: bad })).toMatchObject({ ok: false });
  }
  for (const call of [signUp, logIn, resetPassword])
    expect(await call(undefined as never)).toMatchObject({ ok: false });
  expect(await signUp({ name: "a".repeat(81), email, password })).toMatchObject({ ok: false });
  expect(fetched).not.toHaveBeenCalled();
});

test("says what is wrong with a short password or a made-up reset link", async () => {
  expect(await signUp({ name: "Alex", email: newEmail(), password: "short" })).toEqual({
    ok: false,
    message: "Use at least 8 characters for your password.",
  });
  expect(await resetPassword({ token: "made-up", password })).toMatchObject({
    message: expect.stringContaining("expired or has already been used"),
  });
});

test("won't email a link to somebody else's site", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  request.origin = "https://evil.example";
  const email = newEmail();
  expect(await signUp({ name: "Alex", email, password })).toMatchObject({ ok: false });
  expect(await requestPasswordReset(email)).toMatchObject({ ok: false });
  expect(await emailsTo(email)).toEqual([]);
});

test("gives the same answer whether or not an email has an account", async () => {
  const email = newEmail();
  const first = await signUp({ name: "Alex", email, password });
  expect(first).toEqual({ ok: true });
  expect(await signUp({ name: "Sam", email, password: "another one" })).toEqual(first);
  expect(await requestPasswordReset(newEmail())).toEqual({ ok: true });
  expect(await logIn({ email: newEmail(), password })).toEqual(
    await logIn({ email, password: "not the password" }),
  );
});

test("waits for a sleeping database, then carries on", async () => {
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(reply(503, {}, { "retry-after": "1" }))
    .mockResolvedValueOnce(reply(200));
  expect(await requestPasswordReset(newEmail())).toEqual({ ok: true });
  expect(fetched).toHaveBeenCalledTimes(2);
});

test("stops waiting in the end, and explains too many tries", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.useFakeTimers();
  const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply(503));
  const asleep = requestPasswordReset(newEmail());
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await asleep).toMatchObject({ ok: false });

  fetched.mockImplementation(async () => reply(429));
  expect(await logIn({ email: newEmail(), password })).toMatchObject({
    message: expect.stringContaining("Too many tries"),
  });
});

test("doesn't wait forever for a request that hangs", async () => {
  const limit = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (_, options) =>
      new Promise((_, reject) =>
        options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason)),
      ),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  const hanging = requestPasswordReset(newEmail());
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  limit.abort(new Error("too slow"));
  expect(await hanging).toMatchObject({ message: expect.stringContaining("on our side") });
  expect(timeout).toHaveBeenCalledWith(10_000);
});

test("says it's our fault when the backend is down, without logging who asked", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const email = newEmail();
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError(`failed for ${email}`));
  for (const answer of [
    await signUp({ name: "Alex", email, password }),
    await sendConfirmation(email),
    await logIn({ email, password }),
    await requestPasswordReset(email),
    await resetPassword({ token: "abc", password }),
  ])
    expect(answer).toEqual({
      ok: false,
      message: "Something went wrong on our side. Try again in a minute.",
    });
  expect(request.cookies.size).toBe(0);
  expect(JSON.stringify(logged.mock.calls)).not.toContain(email);
});

test("keeps a deployed site's session where page scripts can't read it", async () => {
  const answer = reply(200);
  answer.headers.append("set-cookie", "amplifygen3.session_token=; Max-Age=0; Path=/");
  answer.headers.append(
    "set-cookie",
    "__Host-amplifygen3.session_token=abc.d%2Fe%3D; Path=/; HttpOnly; Secure; SameSite=Lax",
  );
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(answer);
  expect(await logIn({ email: newEmail(), password })).toEqual({ ok: true });
  expect([...request.cookies]).toEqual([
    [
      "__Host-amplifygen3.session_token",
      {
        value: "abc.d/e=",
        options: expect.objectContaining({
          httpOnly: true,
          secure: true,
          sameSite: "lax",
          path: "/",
        }),
      },
    ],
  ]);
});

test("uses HTTPS-only cookies whenever the backend does, whatever the cookie is called", async () => {
  vi.stubEnv("AMPLIFY_BACKEND_URL", "https://backend.example");
  const answer = reply(200);
  answer.headers.append("set-cookie", "amplifygen3.session_token=abc; Path=/");
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(answer);
  expect(await logIn({ email: newEmail(), password })).toEqual({ ok: true });
  expect(request.cookies.get("amplifygen3.session_token")?.options).toMatchObject({ secure: true });
  vi.unstubAllEnvs();
});

test("fails cleanly when the session cookie is broken or missing", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const cookie of ["amplifygen3.session_token=%E0%A4%A; Path=/", "amplifygen3.session_token=", "other=1"]) {
    const answer = reply(200);
    answer.headers.append("set-cookie", cookie);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(answer);
    expect(await logIn({ email: newEmail(), password })).toMatchObject({ ok: false });
    expect(request.cookies.size).toBe(0);
  }
});

test("sends people without a real session to log in", async () => {
  expect(await getManager()).toBeNull();
  await expect(requireManager()).rejects.toThrow("NEXT_REDIRECT");
  request.cookies.set("amplifygen3.session_token", { value: "made.up" });
  expect(await getManager()).toBeNull();
  await expect(requireManager()).rejects.toThrow("NEXT_REDIRECT");
});

test("doesn't treat an unreachable backend as being logged out", async () => {
  request.cookies.set("amplifygen3.session_token", { value: "made.up" });
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply(500));
  await expect(getManager()).rejects.toThrow("Can't check the login.");
  vi.mocked(fetch).mockRejectedValue(new TypeError("fetch failed"));
  await expect(getManager()).rejects.toThrow("Can't check the login.");
});

test("logs this device out even if the backend can't be reached", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  request.cookies.set("amplifygen3.session_token", { value: "made.up" });
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
  await expect(logOut()).rejects.toThrow("NEXT_REDIRECT");
  expect(request.cookies.get("amplifygen3.session_token")).toMatchObject({
    value: "",
    options: { maxAge: 0 },
  });
});
