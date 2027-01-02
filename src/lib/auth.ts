"use server";

import { redirect } from "next/navigation";
import { askBackend, endSession, startSession, type Answer } from "@/server/auth";
import { limitEmails, limitLogin, type Wait } from "@/server/limits";

/**
 * Everything the login screens can ask for. Anyone can call these directly, so each one
 * checks what it was given.
 *
 * Emails carry a code to type in, not a link. Amplify's links open Amplify's own pages when they
 * have expired, and we can't change that.
 */
export type AuthResult =
  /** `confirm` means the password was right, but they still need to type the code we emailed. */
  { ok: true; confirm?: true } | { ok: false; message: string };

// ---------- Helpers: only used in this file ----------

/** Amplify only says what is wrong with a code if the email has an account, so we never do. */
const wrongCode = "That code is wrong or has expired. Check it, or send a new one.";

/** What people see for each error code. Used by: explain, and the checks in the main functions. */
const messages: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don’t match. Check them and try again.",
  PASSWORD_TOO_SHORT: "Use at least 8 characters for your password.",
  PASSWORD_TOO_LONG: "Use 128 characters or fewer for your password.",
  INVALID_EMAIL: "Enter an email address, like alex@example.com.",
  INVALID_OTP: wrongCode,
  OTP_EXPIRED: wrongCode,
  TOO_MANY_ATTEMPTS: wrongCode,
  TOO_MANY_TRIES: "Too many tries. Wait a minute, then try again.",
};

/** A refusal with a message. Used by: explain, and every main function except logOut. */
const failed = (message: string): AuthResult => ({ ok: false, message });

/** Such as "12 minutes". Used by: explain. */
function timeLeft(seconds: number) {
  const minutes = Math.ceil(seconds / 60);
  const [count, unit] = minutes < 60 ? [minutes, "minute"] : [Math.ceil(minutes / 60), "hour"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** Turns the backend's answer into a message. Used by: every main function except logOut. */
function explain(answer: Answer | Wait): AuthResult {
  if (answer.ok) return { ok: true };
  if ("seconds" in answer) return failed(`Too many tries. Try again in ${timeLeft(answer.seconds)}.`);
  if (!(answer.code in messages)) console.error("Auth request failed:", answer.code);
  return failed(messages[answer.code] ?? "Something went wrong on our side. Try again in a minute.");
}

/** Text that isn't blank or too long. Used by: isEmail, signUp, logIn, confirmEmail. */
const isText = (value: unknown, most = 254): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= most;

/** Looks like an email address. Used by: every main function except logOut. */
const isEmail = (value: unknown): value is string =>
  isText(value) && /^\S+@\S+\.\S+$/.test(value.trim());

/** Looks like a code from one of our emails. Used by: confirmEmail, resetPassword. */
const isCode = (value: unknown): value is string => typeof value === "string" && /^\d{8}$/.test(value);

/** Emails a code that proves the email is theirs. Used by: signUp, sendCode, logIn. */
const emailCode = (email: string) =>
  askBackend("email-otp/send-verification-otp", { email: email.trim(), type: "email-verification" });

// ---------- Main functions: used by the login screens ----------

/** Makes an account, and emails a code to confirm it. */
export async function signUp(details: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthResult> {
  const { name, email, password } = details ?? {};
  if (!isText(name, 80)) return failed("Enter your name, in 80 characters or fewer.");
  if (!isEmail(email)) return failed(messages.INVALID_EMAIL);
  if (typeof password !== "string") return failed(messages.PASSWORD_TOO_SHORT);
  return explain(
    await limitEmails(async () => {
      // The answer is the same whether or not the email already has an account.
      const made = await askBackend("sign-up/email", {
        name: name.trim(),
        email: email.trim(),
        password,
      });
      return made.ok ? emailCode(email) : made;
    }),
  );
}

/** Emails a new code to confirm an account. The one before stops working. */
export async function sendCode(email: string): Promise<AuthResult> {
  if (!isEmail(email)) return failed(messages.INVALID_EMAIL);
  return explain(await limitEmails(() => emailCode(email)));
}

/** Confirms an email with the code we sent there, and logs in. */
export async function confirmEmail(details: {
  email: string;
  password: string;
  code: string;
}): Promise<AuthResult> {
  const { email, password, code } = details ?? {};
  if (!isEmail(email)) return failed(messages.INVALID_EMAIL);
  if (!isText(password, 1000)) return failed(messages.INVALID_EMAIL_OR_PASSWORD);
  if (!isCode(code)) return failed(wrongCode);
  const login = { email: email.trim(), password, code };
  // The code comes first, so only the owner of the email finds out if it already had an account.
  const checked = await askBackend("email-otp/check-verification-otp", {
    email: login.email,
    type: "email-verification",
    otp: code,
  });
  // Nothing is confirmed if the password is wrong: whoever chose it may not own the email.
  const answer = checked.ok ? await startSession(login) : checked;
  if (!answer.ok && answer.code === "INVALID_EMAIL_OR_PASSWORD")
    return failed(
      "You already have an account, with a different password. Log in with that one, or set a new one.",
    );
  return explain(answer);
}

export async function logIn(details: { email: string; password: string }): Promise<AuthResult> {
  const { email, password } = details ?? {};
  if (!isEmail(email)) return failed(messages.INVALID_EMAIL);
  if (!isText(password, 1000)) return failed(messages.INVALID_EMAIL_OR_PASSWORD);
  const answer = await limitLogin(email.trim(), () =>
    startSession({ email: email.trim(), password }),
  );
  // Only someone with the right password gets this far.
  if (!answer.ok && answer.code === "EMAIL_NOT_VERIFIED") {
    const sent = await emailCode(email);
    return sent.ok ? { ok: true, confirm: true } : explain(sent);
  }
  return explain(answer);
}

export async function logOut() {
  await endSession().catch(() => console.error("Couldn't end a session on the backend."));
  redirect("/login");
}

/** Emails a code for setting a new password, if the email has an account. */
export async function requestPasswordReset(email: string): Promise<AuthResult> {
  if (!isEmail(email)) return failed(messages.INVALID_EMAIL);
  return explain(
    await limitEmails(() => askBackend("email-otp/request-password-reset", { email: email.trim() })),
  );
}

/** Sets a new password with the code we emailed, and logs out everywhere. */
export async function resetPassword(details: {
  email: string;
  code: string;
  password: string;
}): Promise<AuthResult> {
  const { email, code, password } = details ?? {};
  if (!isEmail(email)) return failed(messages.INVALID_EMAIL);
  if (!isCode(code)) return failed(wrongCode);
  if (typeof password !== "string") return failed(messages.PASSWORD_TOO_SHORT);
  return explain(
    await askBackend("email-otp/reset-password", { email: email.trim(), otp: code, password }),
  );
}
