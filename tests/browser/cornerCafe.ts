import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";
import { addDays, dayAt, mondayOf } from "../../src/rota/time";
import { confirmedAccount, testPassword } from "../local-backend";

/** Next week's Monday. */
export const nextWeek = addDays(mondayOf(dayAt(Date.now(), "Europe/London")), 7);

/** Waits for a change to be saved. The page shows it before that. */
export async function saved(page: Page, change: () => Promise<unknown>) {
  const answer = page.waitForResponse(
    (response) => response.request().method() === "POST" && response.url().includes("/app/rota"),
  );
  await change();
  await answer;
}

/** Logs in to a team with Ana, who has both skills, and Ben, who only has Till. */
export async function start(page: Page) {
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
