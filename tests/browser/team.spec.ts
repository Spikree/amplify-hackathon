import { expect, test, type Page } from "@playwright/test";
import { backendUrl, confirmedAccount, linkSentTo, newEmail, testPassword } from "../local-backend";

test.skip(!backendUrl, "Needs the local backend: run `aws amplifygen3 local run` first.");

const press = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true }).click();
const fill = (page: Page, label: string, value: string) =>
  page.getByLabel(label, { exact: true }).fill(value);

async function logIn(page: Page, email: string) {
  await fill(page, "Email", email);
  await fill(page, "Password", testPassword);
  await press(page, "Log in");
}

/** On a phone the menu is hidden, and a tap does nothing until the page has loaded. */
async function showMenu(page: Page) {
  const account = page.getByRole("button", { name: "Your account" });
  await expect(async () => {
    if (await account.isVisible()) return;
    await page.getByRole("button", { name: "Toggle Sidebar" }).first().click({ timeout: 1000 });
    await expect(account).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
}

async function open(page: Page, name: string) {
  await showMenu(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  // On a phone, the menu is still sliding shut.
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("sets up a team, then a second manager joins from an invite", async ({ page, browser }) => {
  await page.goto("/login");
  await logIn(page, await confirmedAccount("Alex"));
  await fill(page, "Team name", "Corner Cafe");
  await press(page, "Create team");
  await expect(page).toHaveURL("/app");
  await expect(page.getByText("Finish setting up")).toBeVisible();

  await open(page, "Skills");
  for (const skill of ["Kitchen", "Keys"]) {
    await press(page, "Add skill");
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Skill name").fill(skill);
    await dialog.getByRole("button", { name: "Add skill" }).click();
    await expect(page.getByRole("button", { name: `Rename ${skill}` })).toBeVisible();
  }

  await open(page, "Staff");
  await press(page, "Add person");
  const panel = page.getByRole("dialog");
  await expect(panel.getByLabel("Weekly limit (hours)")).toHaveValue("48");
  await fill(page, "Name", "Ana");
  await panel.getByLabel("Keys").check();
  await fill(page, "Phone (optional)", "07700 900123");
  await fill(page, "Email (optional)", "ana@nowhere");
  await panel.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByText("Enter an email address, like")).toBeVisible();
  // What was typed is still there after a refusal.
  await expect(panel.getByLabel("Name", { exact: true })).toHaveValue("Ana");
  await expect(panel.getByLabel("Keys")).toBeChecked();
  await fill(page, "Email (optional)", "ana@example.com");
  await panel.getByLabel(/^They’ve agreed/).check();
  await panel.getByRole("button", { name: "Add person" }).click();
  await expect(panel).toHaveCount(0);
  const row = page.getByRole("row", { name: /Ana/ });
  await expect(row).toContainText("Keys");
  await expect(row).toContainText("07700 900123");
  await expect(row.getByText("OK to ask").filter({ visible: true })).toBeVisible();

  await fill(page, "Search staff", "nobody");
  await expect(row).toHaveCount(0);
  await fill(page, "Search staff", "an");
  await open(page, "Overview");
  await expect(page.getByText("Only Ana has Keys")).toBeVisible();

  await open(page, "Staff");
  await press(page, "Actions for Ana");
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No staff yet")).toBeVisible();

  await open(page, "Managers");
  await press(page, "Invite manager");
  const link = await page.getByLabel("Invite link").inputValue();

  // Someone new, in their own browser, with no account yet.
  const other = await (await browser.newContext({ baseURL: new URL(link).origin })).newPage();
  const email = newEmail();
  await other.goto(link);
  await expect(other.getByRole("heading", { name: "Help run Corner Cafe" })).toBeVisible();
  await press(other, "Sign up");
  await fill(other, "Your name", "Priya");
  await fill(other, "Email", email);
  await fill(other, "Password", testPassword);
  await press(other, "Sign up");
  await expect(other.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await other.goto(await linkSentTo(email));
  await logIn(other, email);
  await other.getByRole("link", { name: "Open your invite" }).click();
  await press(other, "Join Corner Cafe");
  await expect(other).toHaveURL("/app");
  await other.goto("/app/managers");
  await expect(other.getByRole("row", { name: /Priya/ })).toContainText("You");

  await page.goto(link);
  await expect(page.getByRole("heading", { name: "This invite doesn’t work any more" })).toBeVisible();

  await page.goto("/app");
  await showMenu(page);
  await press(page, "Your account");
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
});

test("the dashboard needs a login and a team", async ({ page }) => {
  for (const path of ["", "/staff", "/skills", "/managers", "/settings", "/new"]) {
    await page.goto(`/app${path}`);
    await expect(page).toHaveURL("/login");
  }
  await logIn(page, await confirmedAccount("Alex"));
  await expect(page.getByRole("heading", { name: "Welcome, Alex" })).toBeVisible();
  await page.goto("/app/staff");
  await expect(page).toHaveURL("/app/new");
});
