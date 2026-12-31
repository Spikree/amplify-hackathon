import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { backendUrl, confirmedAccount, testPassword } from "../local-backend";

test.skip(!backendUrl, "Needs the local backend: run `aws amplifygen3 local run` first.");

const longSkill = "Refrigerationmaintenanceandcoldstorage12"; // 40 letters, the most allowed.
const longName = "Wolfeschlegelsteinhausen".repeat(4).slice(0, 80);

/** 40 skills and 150 people. Person 1 has every skill, and everyone has skill 1. */
function addBigTeam(email: string) {
  execFileSync("aws", [
    "amplifygen3", "local", "db", "query",
    `with t as (
       insert into teams (name, timezone, min_rest_minutes, max_week_minutes)
       values ('${"Longteamname".repeat(7).slice(0, 80)}', 'Europe/London', 660, 2880) returning id
     ), m as (
       insert into team_managers (team_id, user_id)
       select t.id, u.id from t, auth."user" u where u.email = '${email}'
     ), k as (
       insert into skills (team_id, name)
       select t.id, case n when 2 then '${longSkill}' when 3 then 'Health and safety lead for the night team'::varchar(40)
         else 'Skill ' || lpad(n::text, 2, '0') end
       from t, generate_series(1, 40) n returning id, team_id, name
     ), p as (
       insert into staff (team_id, display_name, phone, email, contact_agreed_at, max_week_minutes)
       select t.id, case n when 2 then '${longName}' else 'Person ' || lpad(n::text, 3, '0') end,
         '07700 900123', case n when 2 then repeat('long', 15) || '@example.com' else 'p' || n || '@example.com' end,
         now(), 2400
       from t, generate_series(1, 150) n returning id, team_id, display_name
     )
     insert into staff_skills (team_id, staff_id, skill_id)
     select p.team_id, p.id, k.id from p, k
     where p.display_name = 'Person 001' or k.name = 'Skill 01'
        or (k.name > 'Skill 20' and hashtext(p.display_name || k.name) % 12 = 0)`,
  ]);
}

const pages = { "/app": "Overview", "/app/staff": "Staff", "/app/skills": "Skills" };

/** How far the page, and each table on it, runs off the side. */
const cutOff = (page: Page) =>
  page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll("[data-slot=table-container]")].map(
      (box) => box.scrollWidth - box.clientWidth,
    ),
  );

/** The pop-up holds the whole list: its last row can be reached, and nothing runs off the side. */
async function inPopup(page: Page, title: string, last: string | RegExp) {
  const popup = page.getByRole("dialog", { name: title });
  const row = popup.getByRole("listitem").filter({ hasText: last });
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeInViewport({ ratio: 1 });
  const list = popup.getByRole("list");
  expect(await list.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
  await popup.getByRole("button", { name: "Close" }).click();
  await expect(popup).toHaveCount(0);
}

test("a team with too much of everything still fits", async ({ page, isMobile }) => {
  const email = await confirmedAccount("Alex");
  addBigTeam(email);
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(testPassword);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL("/app");

  for (const width of isMobile ? [320, 390] : [768, 1024, 1280, 1440])
    for (const [path, title] of Object.entries(pages)) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(path);
      await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
      for (const extra of await cutOff(page)) expect(extra, `${title} at ${width}`).toBe(0);
    }

  // Skill names and people stay in view, however far the grid is scrolled.
  await page.goto("/app");
  const grid = page.getByRole("region", { name: "Who can do what" });
  await grid.evaluate((box) => {
    box.scrollIntoView({ block: "end" });
    box.scrollTo(box.scrollWidth, box.scrollHeight);
  });
  await expect(grid.getByRole("columnheader", { name: "Skill 40" })).toBeInViewport({ ratio: 1 });
  await expect(grid.getByRole("rowheader", { name: "Person 150" })).toBeInViewport({ ratio: 1 });

  await page.getByRole("button", { name: "13 more" }).click();
  await inPopup(page, "Needs attention", /^Only Person 001 has Skill 20/);

  // On a phone, the skills page only shows how many people have each one.
  if (!isMobile) {
    await page.goto("/app/skills");
    await page.getByRole("button", { name: "142 more" }).click();
    await inPopup(page, "Who has Skill 01", longName);
  }

  await page.goto("/app/staff");
  const row = page.getByRole("row", { name: /Person 001/ });
  const height = async () => (await row.boundingBox())!.height;
  const before = await height();
  await row.getByRole("button", { name: "32 more" }).click();
  await inPopup(page, "Person 001: skills", "Skill 40");
  expect(await height()).toBe(before);

  await page.getByRole("button", { name: "Actions for Person 001" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Person 001 saved")).toBeVisible();

  await page.getByRole("button", { name: `Actions for ${longName}` }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
  await dialog.getByRole("button", { name: "Remove" }).click();
  const message = page.getByText(`${longName} removed`);
  await expect(message).toBeVisible();
  expect(await message.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
});
