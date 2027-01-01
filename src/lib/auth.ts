"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { askBackend, endSession, startSession, type Answer } from "@/server/auth";
import { limitEmails, limitLogin, type Wait } from "@/server/limits";

/**
 * Everything the login screens can ask for. Anyone can call these directly, so each one
 * checks what it was given.
 */
export type AuthResult = { ok: true } | { ok: false; message: string };

// ---------- Helpers: only used in this file ----------

/** What people see for each error code. Used by: explain, and the checks in the main functions. */
const messages: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don’t match. Check them and try again.",
  PASSWORD_TOO_SHORT: "Use at least 8 characters for your password.",
  PASSWORD_TOO_LONG: "Use 128 characters or fewer for your password.",
  INVALID_EMAIL: "Enter an email address, like alex@example.com.",
  INVALID_TOKEN: "This link has expired or has already been used. Ask for a new one.",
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

/** Text that isn't blank or too long. Used by: isEmail, signUp, logIn, resetPassword. */
const isText = (value: unknown, most = 254): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= most;

/** Looks like an email address. Used by: signUp, sendConfirmation, logIn, requestPasswordReset. */
const isEmail = (value: unknown): value is string =>
  isText(value) && /^\S+@\S+\.\S+$/.test(value.trim());

/**
 * A page on this site, for a link in an email. The backend refuses any address that isn't
 * ours, so a forged one can't send people somewhere else.
 * Used by: confirmedPage, requestPasswordReset.
 */
async function ourPage(path: string) {
  const origin = (await headers()).get("origin");
  if (!origin) throw new Error("No origin on the request.");
  return new URL(path, origin).href;
}

/** Where a confirmation link leads. Used by: signUp, sendConfirmation, logIn. */
const confirmedPage = () => ourPage("/login?confirmed=1");

// ---------- Main functions: used by the login screens ----------

export async function signUp(details: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthResult> {
  const { name, email, password } = details ?? {};
  if (!isText(name, 80)) return failed("Enter your name, in 80 characters or fewer.");
  if (!isEmail(email)) return failed(messages.INVALID_EMAIL);
  if (typeof password !== "string") return failed(messages.PASSWORD_TOO_SHORT);
  // The answer is the same whether or not the email already has an account.
  const callbackURL = await confirmedPage();
  return explain(
    await limitEmails(() =>
      askBackend("sign-up/email", { name: name.trim(), email: email.trim(), password, callbackURL }),
    ),
  );
}

export async function sendConfirmation(email: string): Promise<AuthResult> {
  if (!isEmail(email)) return failed(messages.INVALID_EMAIL);
  const callbackURL = await confirmedPage();
  return explain(
    await limitEmails(() => askBackend("send-verification-email", { email: email.trim(), callbackURL })),
  );
}

export async function logIn(details: { email: string; password: string }): Promise<AuthResult> {
  const { email, password } = details ?? {};
  if (!isEmail(email)) return failed(messages.INVALID_EMAIL);
  if (!isText(password, 1000)) return failed(messages.INVALID_EMAIL_OR_PASSWORD);
  const callbackURL = await confirmedPage();
  const answer = await limitLogin(email.trim(), () =>
    startSession({ email: email.trim(), password, callbackURL }),
  );
  // Only someone with the right password gets this far, and the backend sends the link again.
  if (!answer.ok && answer.code === "EMAIL_NOT_VERIFIED")
    return failed(
      `Confirm your email first. Open the link we sent to ${email.trim()}, then log in. It may be in your spam folder.`,
    );
  return explain(answer);
}

export async function logOut() {
  await endSession().catch(() => console.error("Couldn't end a session on the backend."));
  redirect("/login");
}

export async function requestPasswordReset(email: string): Promise<AuthResult> {
  if (!isEmail(email)) return failed(messages.INVALID_EMAIL);
  const redirectTo = await ourPage("/reset-password");
  return explain(
    await limitEmails(() => askBackend("request-password-reset", { email: email.trim(), redirectTo })),
  );
}

export async function resetPassword(details: {
  token: string;
  password: string;
}): Promise<AuthResult> {
  const { token, password } = details ?? {};
  if (!isText(token, 1000)) return failed(messages.INVALID_TOKEN);
  if (typeof password !== "string") return failed(messages.PASSWORD_TOO_SHORT);
  return explain(await askBackend("reset-password", { token, newPassword: password }));
}
