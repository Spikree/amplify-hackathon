import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  confirmEmail,
  logIn,
  logOut,
  requestPasswordReset,
  resetPassword,
  sendCode,
  signUp,
} from "@/lib/auth";
import { getManager, requireManager } from "@/server/auth";
import { codeSentTo, confirmedAccount, emailSentTo, newEmail } from "../local-backend";

const request = vi.hoisted(() => ({
  cookies: new Map<string, { value: string; options?: Record<string, unknown> }>(),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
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
/** What the backend says to someone who logs in. */
const loggedIn = (cookie: string, emailVerified = true) => {
  const answer = reply(200, { user: { emailVerified } });
  answer.headers.append("set-cookie", cookie);
  return answer;
};
const wrongCode = { ok: false, message: expect.stringContaining("wrong or has expired") };

beforeEach(() => request.cookies.clear());
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("refuses bad input without asking the backend", async () => {
  const fetched = vi.spyOn(globalThis, "fetch");
  const email = newEmail();
  const code = "12345678";
  // Anyone can call these with anything, whatever the types say.
  const junk = [undefined, null, 7, {}, [], "", "   ", "no-at-sign", `${"a".repeat(260)}@b.co`];
  for (const bad of junk as string[]) {
    expect(await signUp({ name: "Alex", email: bad, password })).toMatchObject({ ok: false });
    expect(await logIn({ email: bad, password })).toMatchObject({ ok: false });
    expect(await sendCode(bad)).toMatchObject({ ok: false });
    expect(await confirmEmail({ email: bad, password, code })).toMatchObject({ ok: false });
    expect(await requestPasswordReset(bad)).toMatchObject({ ok: false });
    expect(await resetPassword({ email: bad, code, password })).toMatchObject({ ok: false });
  }
  for (const bad of [undefined, null, 7, {}, []] as unknown as string[]) {
    expect(await signUp({ name: bad, email, password })).toMatchObject({ ok: false });
    expect(await signUp({ name: "Alex", email, password: bad })).toMatchObject({ ok: false });
    expect(await logIn({ email, password: bad })).toMatchObject({ ok: false });
    expect(await confirmEmail({ email, password: bad, code })).toMatchObject({ ok: false });
    expect(await resetPassword({ email, code, password: bad })).toMatchObject({ ok: false });
  }
  for (const bad of [undefined, null, 12345678, {}, "", "1234567", "123456789", "1234 678", "abcdefgh", "１２３４５６７８"]) {
    expect(await confirmEmail({ email, password, code: bad as string })).toEqual(wrongCode);
    expect(await resetPassword({ email, password, code: bad as string })).toEqual(wrongCode);
  }
  for (const call of [signUp, logIn, confirmEmail, resetPassword])
    expect(await call(undefined as never)).toMatchObject({ ok: false });
  expect(await signUp({ name: "a".repeat(81), email, password })).toMatchObject({ ok: false });
  expect(fetched).not.toHaveBeenCalled();
});

test("nobody gets in until they type the code we emailed", async () => {
  const email = newEmail();
  expect(await signUp({ name: "Alex", email, password })).toEqual({ ok: true });
  const first = await codeSentTo(email);
  // The right password isn't enough, and gets them a newer code.
  expect(await logIn({ email, password })).toEqual({ ok: true, confirm: true });
  const second = await codeSentTo(email, 2);
  expect(await logIn({ email, password: "not the password" })).toMatchObject({ ok: false });
  expect(await confirmEmail({ email, password, code: first })).toEqual(wrongCode);
  expect(request.cookies.size).toBe(0);

  expect(await confirmEmail({ email: ` ${email.toUpperCase()} `, password, code: second })).toEqual({ ok: true });
  expect(await getManager()).toMatchObject({ name: "Alex", email });
  request.cookies.clear();
  expect(await confirmEmail({ email, password, code: second })).toEqual(wrongCode);
  expect(await logIn({ email, password })).toEqual({ ok: true });
});

test("whoever owns an email gets the account, not whoever signed up with it first", async () => {
  const email = newEmail();
  await signUp({ name: "Not Alex", email, password: "somebody else" });
  expect(await signUp({ name: "Alex", email, password })).toEqual({ ok: true });
  expect(await confirmEmail({ email, password, code: await codeSentTo(email, 2) })).toMatchObject({
    message: expect.stringContaining("different password"),
  });
  // That didn't confirm the email, so the first person still can't get in.
  expect(await logIn({ email, password: "somebody else" })).toEqual({ ok: true, confirm: true });
  expect(request.cookies.size).toBe(0);

  await requestPasswordReset(email);
  const code = await codeSentTo(email, 4);
  expect(await resetPassword({ email, code, password })).toEqual({ ok: true });
  expect(await logIn({ email, password: "somebody else" })).toMatchObject({ ok: false });
  expect(await logIn({ email, password })).toEqual({ ok: true });
});

test("a code sets a new password once, and logs out everywhere else", async () => {
  const email = await confirmedAccount();
  await logIn({ email, password });
  await requestPasswordReset(email);
  const code = await codeSentTo(email, 2);
  // A password we can't use doesn't use up the code.
  expect(await resetPassword({ email, code, password: "short" })).toEqual({
    ok: false,
    message: "Use at least 8 characters for your password.",
  });
  expect(await resetPassword({ email, code, password: "a better password" })).toEqual({ ok: true });
  expect(await resetPassword({ email, code, password: "a third password" })).toEqual(wrongCode);
  expect(await getManager()).toBeNull();
  expect(await logIn({ email, password })).toMatchObject({ ok: false });
  expect(await logIn({ email, password: "a better password" })).toEqual({ ok: true });
});

test("emails never have a link in them", async () => {
  const email = newEmail();
  await signUp({ name: "Alex", email, password });
  const confirm = await emailSentTo(email);
  await requestPasswordReset(email);
  const reset = await emailSentTo(email, 2);
  expect(confirm).toContain("continue your verification");
  expect(reset).toContain("continue your password reset");
  // An old link would open Amplify's own error page.
  for (const sent of [confirm, reset]) expect(sent).not.toMatch(/https?:|href/);
});

test("gives the same answer whether or not an email has an account", async () => {
  const email = newEmail();
  const first = await signUp({ name: "Alex", email, password });
  expect(first).toEqual({ ok: true });
  expect(await signUp({ name: "Sam", email, password: "another one" })).toEqual(first);
  expect(await requestPasswordReset(newEmail())).toEqual({ ok: true });
  expect(await sendCode(newEmail())).toEqual({ ok: true });
  expect(await logIn({ email: newEmail(), password })).toEqual(
    await logIn({ email, password: "not the password" }),
  );
  // The backend gives up on a real code after three wrong ones, and only says so if there was one.
  await requestPasswordReset(email);
  const code = "00000000";
  for (let i = 0; i < 5; i++)
    for (const to of [email, newEmail()]) {
      expect(await resetPassword({ email: to, code, password })).toEqual(wrongCode);
      expect(await confirmEmail({ email: to, code, password })).toEqual(wrongCode);
    }
});

test("says what is wrong with a short password", async () => {
  expect(await signUp({ name: "Alex", email: newEmail(), password: "short" })).toEqual({
    ok: false,
    message: "Use at least 8 characters for your password.",
  });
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
    await sendCode(email),
    await confirmEmail({ email, password, code: "12345678" }),
    await logIn({ email, password }),
    await requestPasswordReset(email),
    await resetPassword({ email, password, code: "12345678" }),
  ])
    expect(answer).toEqual({
      ok: false,
      message: "Something went wrong on our side. Try again in a minute.",
    });
  expect(request.cookies.size).toBe(0);
  expect(JSON.stringify(logged.mock.calls)).not.toContain(email);
});

test("keeps a deployed site's session where page scripts can't read it", async () => {
  const answer = loggedIn("amplifygen3.session_token=; Max-Age=0; Path=/");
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
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(loggedIn("amplifygen3.session_token=abc; Path=/"));
  expect(await logIn({ email: newEmail(), password })).toEqual({ ok: true });
  expect(request.cookies.get("amplifygen3.session_token")?.options).toMatchObject({ secure: true });
  vi.unstubAllEnvs();
});

test("fails cleanly when the session cookie is broken or missing", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const cookie of ["amplifygen3.session_token=%E0%A4%A; Path=/", "amplifygen3.session_token=", "other=1"]) {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(loggedIn(cookie));
    expect(await logIn({ email: newEmail(), password })).toMatchObject({ ok: false });
    expect(request.cookies.size).toBe(0);
  }
});

test("ends the session of someone who hasn't confirmed their email", async () => {
  const fetched = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(loggedIn("amplifygen3.session_token=abc.d%2Fe; Path=/", false))
    .mockRejectedValueOnce(new TypeError("fetch failed"))
    .mockResolvedValueOnce(reply(200));
  expect(await logIn({ email: newEmail(), password })).toEqual({ ok: true, confirm: true });
  expect(request.cookies.size).toBe(0);
  expect(fetched.mock.calls.map(([url]) => String(url).split("/auth/")[1])).toEqual([
    "sign-in/email",
    "sign-out",
    "email-otp/send-verification-otp",
  ]);
  expect(fetched.mock.calls[1][1]!.headers).toMatchObject({ cookie: "amplifygen3.session_token=abc.d%2Fe" });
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
