import { expect, test, type Page } from "@playwright/test";
import {
  backendUrl,
  confirmedAccount,
  linkSentTo,
  newEmail,
  testPassword as password,
} from "../local-backend";

test.skip(!backendUrl, "Needs the local backend: run `aws amplifygen3 local run` first.");

const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const heading = (page: Page, name: string) => page.getByRole("heading", { name });

async function fillIn(page: Page, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values))
    await page.getByLabel(label, { exact: true }).fill(value);
}

async function logIn(page: Page, email: string, word = password) {
  await page.goto("/login");
  await fillIn(page, { Email: email, Password: word });
  await press(page, "Log in");
}

test("signs up, confirms the email, logs in and logs out", async ({ page, context }) => {
  const email = newEmail();
  await page.goto("/signup");
  await fillIn(page, { "Your name": "Alex Reed", Email: email, Password: password });
  await press(page, "Sign up");
  await expect(heading(page, "Check your email")).toBeVisible();

  await logIn(page, email);
  await expect(page.getByText("Confirm your email first.")).toBeVisible();

  await page.goto(await linkSentTo(email));
  await expect(page.getByText("Email confirmed.")).toBeVisible();
  await fillIn(page, { Email: email, Password: password });
  await press(page, "Log in");
  await expect(heading(page, "Welcome, Alex Reed")).toBeVisible();

  const [session] = await context.cookies();
  expect(session).toMatchObject({ httpOnly: true, sameSite: "Lax" });
  await page.reload();
  await expect(heading(page, "Welcome, Alex Reed")).toBeVisible();
  await page.goto("/login");
  await expect(page).toHaveURL("/app/new");

  await press(page, "Log out");
  await expect(page).toHaveURL("/login");
  expect(await context.cookies()).toEqual([]);
  // A copy of the old cookie is no use either.
  await context.addCookies([session]);
  await page.goto("/app");
  await expect(page).toHaveURL("/login");
});

test("keeps people out without a login, or with the wrong password", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL("/login");
  await logIn(page, await confirmedAccount(), "not the password");
  await expect(page.getByText("That email and password don’t match.")).toBeVisible();
  await page.goto("/app");
  await expect(page).toHaveURL("/login");
});

test("sets a new password from an emailed link, once", async ({ page }) => {
  const email = await confirmedAccount();
  await page.goto("/forgot-password");
  await fillIn(page, { Email: email });
  await press(page, "Send the link");
  await expect(heading(page, "Check your email")).toBeVisible();

  const link = await linkSentTo(email, 2);
  await page.goto(link);
  const form = page.url();
  await fillIn(page, { "New password": "a better password" });
  await press(page, "Change password");
  await expect(heading(page, "Password changed")).toBeVisible();

  await logIn(page, email);
  await expect(page.getByText("That email and password don’t match.")).toBeVisible();
  await logIn(page, email, "a better password");
  await expect(heading(page, "Welcome, Alex")).toBeVisible();

  // The used link stops at Amplify's own error page, and the old form no longer works either.
  await page.goto(link);
  await expect(page.getByText("This link is invalid or has expired.")).toBeVisible();
  await page.goto(form);
  await fillIn(page, { "New password": "a third password" });
  await press(page, "Change password");
  await expect(page.getByText("expired or has already been used")).toBeVisible();
});

test("offers the link again after a minute", async ({ page }) => {
  await page.clock.install();
  await page.goto("/signup");
  await fillIn(page, { "Your name": "Alex", Email: newEmail(), Password: password });
  await press(page, "Sign up");
  const again = page.getByRole("button", { name: "Send it again" });
  await expect(again).toHaveAttribute("aria-disabled", "true");
  await page.clock.runFor(61_000);
  await expect(again).toHaveAttribute("aria-disabled", "false");
  await again.click();
  await expect(page.getByText("Sent again.")).toBeVisible();
  await expect(again).toHaveAttribute("aria-disabled", "true");
});

test("says how long to wait after too many wrong passwords", async ({ page }) => {
  const email = await confirmedAccount();
  // Amplify adds this to each visit once the site is online. This one is only for examples.
  const home = Array.from({ length: 2 }, () => Math.ceil(Math.random() * 65_535).toString(16));
  await page.setExtraHTTPHeaders({ "cloudfront-viewer-address": `2001:db8:${home.join(":")}::1:443` });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  const tryWith = async (word: string, answer: RegExp) => {
    await page.getByLabel("Password", { exact: true }).fill(word);
    const sent = page.waitForResponse((response) => response.request().method() === "POST");
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await sent;
    await expect(page.getByText(answer)).toBeVisible();
  };
  for (let i = 0; i < 5; i++) await tryWith(`wrong ${i}`, /don’t match/);
  await tryWith(password, /Too many tries\. Try again in 15 minutes\./);
});
