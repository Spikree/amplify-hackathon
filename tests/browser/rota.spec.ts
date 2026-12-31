import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { addDays, dayAt, mondayOf } from "../../src/rota/time";
import { backendUrl, confirmedAccount, testPassword } from "../local-backend";

test.skip(!backendUrl, "Needs the local backend: run `aws amplifygen3 local run` first.");

/** A team with Ana, who has both skills, and Ben, who only has Till. */
async function start(page: Page) {
  const email = await confirmedAccount("Alex");
  execFileSync("aws", [
    "amplifygen3", "local", "db", "query",
    `with t as (insert into teams (name) values ('Corner Cafe') returning id),
     m as (insert into team_managers select t.id, u.id from t, auth."user" u where u.email = '${email}'),
     k as (insert into skills (team_id, name) select t.id, n from t, unnest(array['Keys', 'Till']) n returning *),
     p as (insert into staff (team_id, display_name, max_week_minutes)
       select t.id, n, 2400 from t, unnest(array['Ana', 'Ben']) n returning *)
     insert into staff_skills select k.team_id, p.id, k.id from k, p where k.name = 'Till' or p.display_name = 'Ana'`,
  ]);
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(testPassword);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL("/app");
}

test("plans a week, checks it, and copies it to the next", async ({ page, isMobile }) => {
  await start(page);
  const week = addDays(mondayOf(dayAt(Date.now(), "Europe/London")), 7);
  const press = (name: string | RegExp) => page.getByRole("button", { name }).click();
  const sheet = page.getByRole("dialog");
  const problems = page.locator("section", { hasText: "Needs attention" }).first();
  /** Phones show one day at a time. */
  const show = async (day: string) => {
    if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: day.slice(0, 3) }).click();
  };

  await page.goto(`/app/rota?week=${week}`);
  await expect(page.getByText("Nothing planned yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy last week" })).toHaveCount(0);
  await press("Add shifts");
  await sheet.getByLabel("Skill needed").selectOption("Till");
  await sheet.getByText("Tue", { exact: true }).click();
  await sheet.getByRole("button", { name: "Add shifts" }).click();
  await expect(sheet.getByText("Choose someone, or add an empty place.")).toBeVisible();
  await sheet.getByLabel("Ana").check();
  await sheet.getByRole("button", { name: "Add shifts" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Till on Monday, 9am to 5pm Ana" })).toBeVisible();
  await expect(problems).toContainText("Every shift is filled, and nothing breaks a rule.");

  // Opening hours find the time when nobody is in.
  await page.getByRole("link", { name: "Add your opening hours" }).click();
  await page.getByLabel("Monday: closes").fill("18:00");
  await press("Copy Monday to every day");
  for (const day of ["Wednesday", "Thursday", "Friday", "Saturday", "Sunday"])
    await page.getByRole("combobox", { name: day }).selectOption("Closed");
  // Nothing is cut off at the side.
  const form = page.locator("form", { hasText: "Save opening hours" });
  expect(await form.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
  await press("Save opening hours");
  await expect(page.getByText("Opening hours saved")).toBeVisible();
  await page.goto(`/app/rota?week=${week}`);
  await press("Nobody is working from 5pm to 6pm on Monday and Tuesday");
  await expect(sheet.getByRole("checkbox", { name: "Tuesday" })).toBeChecked();
  await expect(sheet.getByLabel("Starts")).toHaveValue("17:00");
  await sheet.getByLabel("Skill needed").selectOption("Keys");
  await sheet.getByLabel("Ben").check();
  // Starting earlier would put Ana in two places. Ben has no keys, but that's only a warning.
  await sheet.getByLabel("Ana").check();
  await sheet.getByLabel("Starts").fill("16:00");
  await sheet.getByRole("button", { name: "Add shifts" }).click();
  await expect(sheet.getByText("Ana is already working at that time on Monday.")).toBeVisible();
  await sheet.getByLabel("Ana").uncheck();
  await sheet.getByRole("button", { name: "Add shifts" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(problems).toContainText("Ben doesn’t have Keys, for Monday from 4pm to 6pm");
  await expect(problems).not.toContainText("Nobody is working");

  // Changing one shift leaves the other days alone.
  await show("Tuesday");
  await press(/^Keys on Tuesday/);
  await sheet.getByLabel("Ben").uncheck();
  await sheet.getByLabel("Ana").check();
  await sheet.getByLabel("Starts").fill("17:00");
  await sheet.getByLabel("Empty places to fill later").fill("1");
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: /^Keys on Tuesday, 5pm to 6pm.*Nobody yet.*Ana/ })).toBeVisible();
  await expect(problems).toContainText("Keys on Tuesday, 5pm to 6pm, needs someone");
  await show("Monday");
  await press(/^Keys on Monday/);
  await sheet.getByRole("button", { name: "Remove shift" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Shift removed")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Keys on Monday/ })).toHaveCount(0);

  // Ana is away for the first Monday after that, so the copy leaves a gap there.
  await page.goto("/app/staff");
  await press("Actions for Ana");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await sheet.getByLabel("First day").fill(addDays(week, 7));
  await sheet.getByRole("button", { name: "Add time away" }).click();
  await expect(sheet.getByRole("button", { name: /^Remove time away/ })).toBeVisible();
  await sheet.getByLabel("First day").fill(week);
  await sheet.getByRole("button", { name: "Add time away" }).click();
  await expect(page.getByText("Time away added. Ana is on 1 shift then.")).toBeVisible();
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("row", { name: /Ana/ })).toContainText("Away");

  await page.goto(`/app/rota?week=${week}`);
  await expect(problems).toContainText("Ana is away on Monday, but is on Till from 9am to 5pm");
  await page.getByRole("link", { name: "Week after" }).click();
  await press("Copy last week");
  await expect(page.getByText("Copied 4 shifts. 2 need someone.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Till on Monday, 9am to 5pm Nobody yet" })).toBeVisible();

  // Weeks that are over can be read, but not changed.
  await page.goto(`/app/rota?week=${addDays(week, -28)}`);
  await expect(page.getByText("Nothing was planned")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add shifts" })).toHaveCount(0);
  await page.goto("/app/rota?week=nonsense");
  await expect(page.getByText("Nothing planned yet")).toBeVisible();
});
