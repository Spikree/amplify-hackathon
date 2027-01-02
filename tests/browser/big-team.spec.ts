import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { addDays, dayAt, mondayOf } from "../../src/rota/time";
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

/**
 * Open round the clock, with 60 people on days, 30 on nights, a skill with the longest name, and
 * twelve one-hour shifts at once. The nights leave too little rest before the days.
 */
function addBigWeek(email: string) {
  execFileSync("aws", [
    "amplifygen3", "local", "db", "query",
    `with t as (
       select m.team_id as id from team_managers m join auth."user" u on u.id = m.user_id where u.email = '${email}'
     ), o as (
       insert into opening_hours select t.id, d, '00:00', '00:00' from t, generate_series(1, 7) d
     ), w as (
       insert into rota_weeks (team_id, week_start) select t.id, '${nextWeek}' from t returning id, team_id
     ), p as (
       select s.id, row_number() over (order by s.display_name) as n from staff s join t on t.id = s.team_id
     ), plan as (
       select gen_random_uuid() as id, x.skill, d, x.a, x.b, x.n
       from generate_series(0, 6) d, (
         select 'Skill 01' as skill, 6 as a, 14 as b, n from generate_series(1, 60) n
         union all select 'Skill 01', 22, 30, n from generate_series(41, 70) n where n > 60
         union all select 'Skill 01', 22, 30, n from generate_series(71, 90) n
         union all select '${longSkill}', 15, 16, null from generate_series(1, 5)
         union all select 'Skill ' || n, 15, 16, 80 + n from generate_series(11, 22) n
       ) x
     ), made as (
       insert into shifts (id, team_id, rota_week_id, skill_id, during)
       select plan.id, w.team_id, w.id, k.id, tstzrange(
         ('${nextWeek}'::date + make_interval(days => d, hours => a)) at time zone 'Europe/London',
         ('${nextWeek}'::date + make_interval(days => d, hours => b)) at time zone 'Europe/London')
       from plan, w join skills k on k.team_id = w.team_id where k.name = plan.skill
       returning id, team_id, during
     )
     insert into assignments (shift_id, team_id, staff_id, during)
     select made.id, made.team_id, p.id, made.during
     from made join plan on plan.id = made.id join p on p.n = plan.n`,
  ]);
}

const nextWeek = addDays(mondayOf(dayAt(Date.now(), "Europe/London")), 7);
const rota = `/app/rota?week=${nextWeek}`;
const pages = { "/app": "Overview", "/app/staff": "Staff", "/app/skills": "Skills", [rota]: "Rota" };

/** How far the page, and each box and table on it, runs off the side. */
const cutOff = (page: Page) =>
  page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll("[data-slot=table-container], main section > .overflow-clip")].map(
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
  addBigWeek(email);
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

  // The day names stay in view while a busy day on a phone scrolls sideways.
  await page.goto(rota);
  const week = page.getByRole("region", { name: "The week" });
  await week.evaluate((box) => {
    box.scrollIntoView();
    box.scrollTo(box.scrollWidth, 0);
  });
  await expect(week.getByRole("heading", { name: /^Monday/ })).toBeInViewport({ ratio: 1 });
  // A wide screen always fits the whole week, even with one-hour shifts. Hovering shows what's cut off.
  if (!isMobile) {
    for (const width of [1024, 1280, 1920, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await week.evaluate((box) => box.scrollWidth - box.clientWidth), `The week at ${width}`).toBe(0);
    }
    await expect(week.getByRole("button", { name: /^Skill 11 on Monday/ })).toHaveAttribute("title", /3pm to 4pm\nPerson 092$/);
  }
  const days = week.getByRole("button", { name: /^Skill 01 on Monday, 6am to 2pm/ });
  await expect(days).toContainText("and 48 more");
  await expect(week.getByRole("button", { name: /5 places empty/ }).first()).toBeVisible();
  // A shift from the long list opens on top of it, and closes back to it.
  await page.getByRole("button", { name: /^See all \d+$/ }).click();
  const all = page.getByRole("dialog", { name: "Needs attention" });
  await all.getByRole("button").first().click();
  const sheet = page.getByRole("dialog", { name: /shift/ });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await all.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await days.click();
  await sheet.getByLabel("Search people").fill("Person 149");
  await sheet.getByLabel("Person 149").check();
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(days).toContainText("and 49 more");

  // Someone who works every day is out all week. Nobody can do seven days, so it takes two people.
  await page.getByRole("button", { name: "Someone’s out" }).click();
  const out = page.getByRole("dialog");
  await out.getByLabel("Search people").fill("Person 001");
  await out.getByRole("button", { name: /^Person 001/ }).click();
  await out.getByText("The rest of that week").click();
  await out.getByRole("button", { name: "Find cover" }).click();
  const repair = page.getByRole("region", { name: "Repair" });
  await expect(repair.getByRole("heading", { name: "Fixed if 2 people say yes" })).toBeVisible();
  // Either of them can be the person with the long name.
  await expect(repair.getByRole("link", { name: /^Call / })).toHaveCount(2);
  for (const extra of await cutOff(page)) expect(extra, "Finding cover").toBe(0);

  await page.goto("/app/staff");
  const row = page.getByRole("row", { name: /Person 001/ });
  const height = async () => (await row.boundingBox())!.height;
  const before = await height();
  await row.getByRole("button", { name: "32 more" }).click();
  await inPopup(page, "Person 001: skills", "Skill 40");
  expect(await height()).toBe(before);
  await expect(page.getByRole("menu")).toHaveCount(0);

  await page.getByRole("button", { name: "Actions for Person 001" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  // Saving is quick, unless the computer is busy with something else.
  await expect(page.getByText("Person 001 saved")).toBeVisible({ timeout: 15_000 });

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
