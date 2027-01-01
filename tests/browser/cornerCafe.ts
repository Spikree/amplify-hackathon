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

/** Logs in to a team with Ana, who has both skills, and Ben, who only has Till. Gives back the email. */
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
  return email;
}

/**
 * Next week: Ana is on Till on Monday and Keys on Tuesday, both 9am to 5pm. Ben can be called, and
 * Cal, who also knows the till, only has an email and hasn't said it's OK to ask.
 */
export function addShifts(email: string) {
  execFileSync("aws", [
    "amplifygen3", "local", "db", "query",
    `with t as (
       select m.team_id as id from team_managers m join auth."user" u on u.id = m.user_id where u.email = '${email}'
     ), called as (
       update staff set phone = '07700 900123', contact_agreed_at = now()
       from t where team_id = t.id and display_name in ('Ana', 'Ben') returning staff.id
     ), cal as (
       insert into staff (team_id, display_name, email, max_week_minutes)
       select id, 'Cal', 'cal@example.com', 2400 from t returning id, team_id
     ), knows as (
       insert into staff_skills (team_id, staff_id, skill_id)
       select cal.team_id, cal.id, k.id from cal join skills k on k.team_id = cal.team_id where k.name = 'Till'
     ), w as (
       insert into rota_weeks (team_id, week_start) select id, '${nextWeek}' from t returning id, team_id
     ), made as (
       insert into shifts (team_id, rota_week_id, skill_id, during)
       select w.team_id, w.id, k.id, tstzrange(
         ('${nextWeek}'::date + make_interval(days => d, hours => 9)) at time zone 'Europe/London',
         ('${nextWeek}'::date + make_interval(days => d, hours => 17)) at time zone 'Europe/London')
       from w join skills k on k.team_id = w.team_id
       join (values ('Till', 0), ('Keys', 1)) plan (skill, d) on plan.skill = k.name
       returning id, team_id, during
     )
     insert into assignments (shift_id, team_id, staff_id, during)
     select made.id, made.team_id, s.id, made.during
     from made join staff s on s.team_id = made.team_id and s.display_name = 'Ana'`,
  ]);
}

/** Ben has no hours to spare on top of their Sunday, and Cal can only work one. */
export function fillHours(email: string) {
  execFileSync("aws", [
    "amplifygen3", "local", "db", "query",
    `update staff set max_week_minutes = case display_name when 'Ben' then 480 else 60 end
     from team_managers m join auth."user" u on u.id = m.user_id
     where u.email = '${email}' and staff.team_id = m.team_id and display_name in ('Ben', 'Cal')`,
  ]);
}

/** Ben is on Till on Sunday of next week, 9am to 5pm. Call it after `addShifts`. */
export function addSunday(email: string) {
  execFileSync("aws", [
    "amplifygen3", "local", "db", "query",
    `with t as (
       select m.team_id as id from team_managers m join auth."user" u on u.id = m.user_id where u.email = '${email}'
     ), made as (
       insert into shifts (team_id, rota_week_id, skill_id, during)
       select t.id, w.id, k.id, tstzrange(
         ('${nextWeek}'::date + interval '6 days 9 hours') at time zone 'Europe/London',
         ('${nextWeek}'::date + interval '6 days 17 hours') at time zone 'Europe/London')
       from t join rota_weeks w on w.team_id = t.id join skills k on k.team_id = t.id and k.name = 'Till'
       returning id, team_id, during
     )
     insert into assignments (shift_id, team_id, staff_id, during)
     select made.id, made.team_id, s.id, made.during
     from made join staff s on s.team_id = made.team_id and s.display_name = 'Ben'`,
  ]);
}
