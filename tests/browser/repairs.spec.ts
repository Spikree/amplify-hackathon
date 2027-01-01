import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { backendUrl } from "../local-backend";
import { addShifts, addSunday, fillHours, nextWeek, saved, start } from "./cornerCafe";

test.skip(!backendUrl, "Needs the local backend: run `aws amplifygen3 local run` first.");

const panel = (page: Page) => page.getByRole("region", { name: "Repair" });
const said = (page: Page, name: string, answer: string) =>
  panel(page).getByRole("group", { name: `What ${name} said` }).getByRole("button", { name: answer });
const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("finds cover: a no, an undo, a yes, then the new rota and its history", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  addShifts(await start(page));

  await page.goto(`/app/rota?week=${nextWeek}`);
  await page.getByRole("button", { name: "Someone’s out" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /^Ana/ }).click();
  await expect(dialog.getByRole("radio", { name: "Till on Monday, 9am to 5pm" })).toBeChecked();
  await saved(page, () => dialog.getByRole("button", { name: "Find cover" }).click());
  await expect(dialog).toHaveCount(0);

  // Ben is asked first, because Cal hasn't said it's OK.
  await expect(panel(page).getByRole("heading", { name: "Fixed if 1 person says yes" })).toBeVisible();
  await expect(panel(page).getByRole("link", { name: "Call Ben, 07700 900123" })).toHaveAttribute("href", "tel:07700900123");
  await expect(page.getByText(/^Ben works Till on Monday, 9am to 5pm, instead of Ana\.$/)).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Change the rota" })).toHaveAttribute("aria-disabled", "true");
  await noSideways(page);

  await saved(page, () => said(page, "Ben", "Said no").click());
  await expect(panel(page).getByRole("link", { name: "Email Cal, cal@example.com" })).toBeVisible();
  await expect(panel(page).getByText("Hasn’t said it’s OK to ask.")).toBeVisible();

  // That was the wrong button.
  await panel(page).getByText("Answers so far (1)").click();
  await saved(page, () => panel(page).getByRole("button", { name: "Undo: Ben said no" }).click());
  await expect(said(page, "Ben", "Said yes")).toBeVisible();
  await saved(page, () => said(page, "Ben", "Said yes").click());

  // It's all saved, so anyone can carry on.
  await page.goto("/app");
  const notice = page.getByRole("region", { name: "Finding cover" });
  await expect(notice).toContainText("Ana can’t come in on Monday");
  await expect(notice).toContainText("1 person said yes so far.");
  await notice.getByRole("link", { name: "Find cover" }).click();
  await expect(said(page, "Ben", "Said yes")).toHaveAttribute("aria-pressed", "true");
  await saved(page, () => panel(page).getByRole("button", { name: "Change the rota" }).click());
  await expect(page.getByText("Rota changed. That’s all covered.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Till on Monday, 9am to 5pm Ben" })).toBeVisible();

  await page.goto("/app");
  await expect(notice).toHaveCount(0);
  await page.getByText(/^Covered in/).click();
  await expect(page.getByText("Ana was marked as out")).toBeVisible();
  await expect(page.getByText("Ben took 1 shift")).toBeVisible();
  await noSideways(page);
  expect(errors).toEqual([]);
});

test("says why nobody can cover, and can be sorted by hand or called off", async ({ page, isMobile }) => {
  addShifts(await start(page));
  await page.goto(`/app/rota?week=${nextWeek}`);
  if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: "Tue" }).click();
  // From the shift itself, there's no need to say who or when.
  await page.getByRole("button", { name: /^Keys on Tuesday/ }).click();
  const sheet = page.getByRole("dialog");
  // A finger's first tap is for dragging its ends.
  if (isMobile && !(await sheet.count())) await page.getByRole("button", { name: /^Keys on Tuesday/ }).click();
  await sheet.getByRole("button", { name: "Someone’s out" }).click();
  await expect(sheet.getByRole("heading", { name: "Ana’s out" })).toBeVisible();
  await expect(sheet.getByRole("radio", { name: "Keys on Tuesday, 9am to 5pm" })).toBeChecked();
  await saved(page, () => sheet.getByRole("button", { name: "Find cover" }).click());

  await expect(panel(page).getByRole("heading", { name: "Nobody can cover this" })).toBeVisible();
  await expect(panel(page).getByText("Doesn’t have Keys: Ben, Cal")).toBeVisible();

  // The rota can still be changed by hand, without losing the repair.
  const notice = page.getByRole("region", { name: "Finding cover" });
  await page.getByRole("button", { name: "Edit by hand" }).click();
  await expect(notice).toContainText("1 shift still needs cover.");
  await notice.getByRole("button", { name: "Find cover" }).click();

  // The shift that needs cover can be pressed to say that it doesn't any more.
  const comeIn = page.getByRole("button", { name: "Yes, they can come in" });
  await page.getByRole("button", { name: /^Keys on Tuesday.*Doesn’t need cover any more\?$/ }).click();
  await expect(page.getByRole("alertdialog", { name: "Ana can come in after all?" })).toBeVisible();
  await saved(page, () => comeIn.click());
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Keys on Tuesday, 9am to 5pm Ana/ })).toBeAttached();

  // Out again, this time leaving the gap.
  await page.goto("/app/rota?out");
  await sheet.getByRole("button", { name: /^Ana/ }).click();
  await sheet.getByRole("radio", { name: "Keys on Tuesday" }).check();
  await sheet.getByRole("button", { name: "Find cover" }).click();
  await saved(page, () => panel(page).getByRole("button", { name: "Leave it open" }).click());
  await expect(page.getByText("Rota changed, with 1 shift still open.")).toBeVisible();
  const open = page.getByRole("button", { name: /^Keys on Tuesday, 9am to 5pm Ana’s out/ });
  await expect(open).toBeAttached();

  // The staff page still knows.
  await page.goto("/app/staff");
  await expect(page.getByRole("row", { name: /Ana/ })).toContainText("Out Tuesday");

  // Coming in after all puts them back on the shift nobody took.
  await page.goto(`/app/rota?week=${nextWeek}`);
  if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: "Tue" }).click();
  await open.click();
  await sheet.getByRole("button", { name: "Ana can come in after all" }).click();
  await saved(page, () => comeIn.click());
  await expect(page.getByRole("button", { name: /^Keys on Tuesday, 9am to 5pm Ana(?!’)/ })).toBeVisible();
  await expect(page.getByText("Nobody yet")).toHaveCount(0);
});

test("finds someone for an empty shift, or stops looking", async ({ page, isMobile }) => {
  addShifts(await start(page));
  const sheet = page.getByRole("dialog");
  const week = page.getByRole("region", { name: "The week" });
  const monday = week.getByRole("button", { name: /^Till on Monday, 9am to 5pm/ });
  const open = async () => {
    await monday.click();
    // A finger's first tap is for dragging its ends.
    if (isMobile && !(await sheet.count())) await monday.click();
  };
  const findCoverForOneMore = async () => {
    await open();
    await expect(sheet.getByRole("button", { name: "Find cover" })).toHaveCount(0);
    await sheet.getByLabel("Empty places to fill later").fill("1");
    await saved(page, () => sheet.getByRole("button", { name: "Save changes" }).click());
    await expect(monday).toContainText("Nobody yet");
    await open();
    // Whatever was in view before, the answer is at the top of the page.
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await saved(page, () => sheet.getByRole("button", { name: "Find cover" }).click());
  };

  await page.goto(`/app/rota?week=${nextWeek}`);
  await findCoverForOneMore();
  await expect(page.getByRole("heading", { name: /^Till needs someone on Monday .*, 9am to 5pm\. Here’s the fix:$/ })).toBeInViewport();
  await expect(page.getByText("Ben works Till on Monday, 9am to 5pm.", { exact: true })).toBeVisible();
  await noSideways(page);
  await saved(page, () => said(page, "Ben", "Said yes").click());
  await saved(page, () => panel(page).getByRole("button", { name: "Change the rota" }).click());
  await expect(page.getByText("Rota changed. That’s all covered.")).toBeVisible();
  await expect(monday).toContainText(/Ana.*Ben/);

  // Another place, which can stay empty after all.
  await findCoverForOneMore();
  await expect(panel(page).getByRole("link", { name: "Email Cal, cal@example.com" })).toBeVisible();
  await page.goto("/app");
  await expect(page.getByRole("region", { name: "Finding cover" })).toContainText("Till needs someone on Monday");
  await expect(page.getByText("1 empty shift", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Find cover" }).click();
  await panel(page).getByRole("button", { name: "Stop looking for Till on Monday, 9am to 5pm" }).click();
  await saved(page, () => page.getByRole("button", { name: "Yes, stop looking" }).click());
  await expect(panel(page)).toHaveCount(0);
  await expect(monday).toContainText("Nobody yet");

  // Picking someone by hand fills the empty place, and unpicking them empties it again.
  await open();
  const empty = sheet.getByLabel("Empty places to fill later");
  await sheet.getByRole("checkbox", { name: /^Cal/ }).check();
  await expect(empty).toHaveValue("0");
  await sheet.getByRole("checkbox", { name: /^Cal/ }).uncheck();
  await expect(empty).toHaveValue("1");
  await sheet.getByRole("checkbox", { name: /^Cal/ }).check();
  await saved(page, () => sheet.getByRole("button", { name: "Save changes" }).click());
  await expect(monday).toContainText("Cal");
  await expect(monday).not.toContainText("Nobody yet");
});

test("there's always a way to find cover, even after the suggestions are gone", async ({ page, isMobile }) => {
  addShifts(await start(page));
  const sheet = page.getByRole("dialog");
  const line = page.getByRole("region", { name: "Needs attention" });
  const week = page.getByRole("region", { name: "The week" });
  const till = week.getByRole("button", { name: /^(Warning)?Till on Monday, 9am to 5pm/ });
  const open = async () => {
    await till.click();
    if (isMobile && !(await sheet.count())) await till.click();
  };

  // Ana is out, then taken off by hand, and that's that. Later Ana is put back on by mistake.
  await page.goto(`/app/rota?week=${nextWeek}`);
  await page.getByRole("button", { name: "Someone’s out" }).click();
  await sheet.getByRole("button", { name: /^Ana/ }).click();
  await sheet.getByText("All day Monday").click();
  await saved(page, () => sheet.getByRole("button", { name: "Find cover" }).click());
  await page.getByRole("button", { name: "Edit by hand" }).click();
  await open();
  await sheet.getByRole("checkbox", { name: /^Ana/ }).uncheck();
  await sheet.getByLabel("Empty places to fill later").fill("1");
  await saved(page, () => sheet.getByRole("button", { name: "Save changes" }).click());
  const notice = page.getByRole("region", { name: "Finding cover" });
  await saved(page, () => notice.getByRole("button", { name: "Done" }).click());
  await expect(notice).toHaveCount(0);
  await open();
  await sheet.getByRole("checkbox", { name: /^Ana/ }).check();
  await saved(page, () => sheet.getByRole("button", { name: "Save changes" }).click());
  await expect(till).toContainText("Ana’s out");

  // From the shift itself.
  await open();
  await expect(sheet.getByRole("button", { name: "Find cover" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  // From the line above the week.
  await expect(line).toContainText("Ana is away on Monday");
  await noSideways(page);
  await saved(page, () => line.getByRole("button", { name: "Find cover" }).click());
  await expect(panel(page).getByRole("link", { name: "Call Ben, 07700 900123" })).toBeVisible();
  // Coming in after all clears both times they were marked as out.
  await panel(page).getByRole("button", { name: "Ana can come in after all" }).click();
  await saved(page, () => page.getByRole("button", { name: "Yes, they can come in" }).click());
  await expect(panel(page)).toHaveCount(0);
  await expect(till).not.toContainText("out");

  // A time with no shift at all needs to know what the shift is first.
  await page.goto("/app/settings");
  await page.getByLabel("Monday: closes").fill("18:00");
  for (const day of ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"])
    await page.getByRole("combobox", { name: day }).selectOption("Closed");
  await page.getByRole("button", { name: "Save opening hours" }).click();
  await expect(page.getByText("Opening hours saved")).toBeVisible();
  await page.goto(`/app/rota?week=${nextWeek}`);
  await expect(line).toContainText("Nobody is working from 5pm to 6pm on Monday");
  await line.getByRole("button", { name: "Find cover" }).click();
  await expect(sheet.getByRole("heading", { name: "Find cover" })).toBeVisible();
  await expect(sheet.getByLabel("Starts")).toHaveValue("17:00");
  await expect(sheet.getByLabel("Empty places to fill later")).toHaveCount(0);
  await sheet.getByRole("checkbox", { name: "Till" }).uncheck();
  await sheet.getByRole("button", { name: "Find cover" }).click();
  await expect(sheet.getByText("Choose at least one skill.")).toBeVisible();
  await sheet.getByRole("checkbox", { name: "Till" }).check();
  await sheet.getByRole("button", { name: "Find cover" }).click();
  await expect(page.getByRole("heading", { name: /^Till needs someone on Monday .*, 5pm to 6pm\. Here’s the fix:$/ })).toBeVisible();
  await expect(panel(page).getByRole("link", { name: "Call Ben, 07700 900123" })).toBeVisible();

  // Stopping leaves the empty shift, and the list of warnings finds cover for it again without adding another.
  await panel(page).getByRole("button", { name: /^Stop looking for Till/ }).click();
  await saved(page, () => page.getByRole("button", { name: "Yes, stop looking" }).click());
  await line.getByRole("button", { name: /^See all/ }).click();
  await saved(page, () => sheet.getByRole("button", { name: /^Find cover: Nobody is working/ }).click());
  await expect(sheet).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: /^Stop looking for Till/ })).toHaveCount(1);
  await expect(panel(page).getByText("2 places")).toHaveCount(0);
  await saved(page, () => said(page, "Ben", "Said yes").click());
  await expect(said(page, "Ben", "Said yes")).toHaveAttribute("aria-pressed", "true");
});

test("turns a yes into a swap, and keeps it after a reload until they've both agreed", async ({ page, isMobile }) => {
  const email = await start(page);
  addShifts(email);
  addSunday(email);
  const dialog = page.getByRole("dialog");
  await page.goto(`/app/rota?week=${nextWeek}`);
  await page.getByRole("button", { name: "Someone’s out" }).click();
  await dialog.getByRole("button", { name: /^Ana/ }).click();
  await saved(page, () => dialog.getByRole("button", { name: "Find cover" }).click());
  await expect(panel(page).getByRole("heading", { name: "Fixed if 1 person says yes" })).toBeVisible();
  await saved(page, () => said(page, "Ben", "Said yes").click());

  // Ben would do both. Ana is only out on Monday, so they could do Ben's Sunday in return.
  await panel(page).getByText(/^Swap shifts with someone \(1\)/).click();
  const swap = panel(page).getByRole("radio", { name: "Ben Ana takes their Till on Sunday, 9am to 5pm." });
  await swap.check();
  await expect(panel(page).getByRole("heading", { name: "Fixed if 2 people say yes" })).toBeVisible();
  await expect(panel(page).getByText("Ben and Ana swap shifts.")).toBeVisible();
  await expect(panel(page).getByText("Already said yes to Till on Monday, 9am to 5pm.")).toBeVisible();
  await expect(page.getByText("Ana works Till on Sunday, 9am to 5pm, instead of Ben.")).toBeVisible();
  await noSideways(page);

  // There's a way back, and Ben's yes to covering still counts.
  await panel(page).getByRole("radio", { name: "No swap" }).check();
  await expect(said(page, "Ben", "Said yes")).toHaveAttribute("aria-pressed", "true");
  await swap.check();

  const change = panel(page).getByRole("button", { name: "Change the rota" });
  await expect(said(page, "Ben", "Said yes")).toHaveAttribute("aria-pressed", "false");
  await saved(page, () => said(page, "Ben", "Said yes").click());
  await expect(change).toHaveAttribute("aria-disabled", "true");
  await page.reload();
  await expect(panel(page).getByText("Ben and Ana swap shifts.")).toBeVisible();
  await expect(said(page, "Ben", "Said yes")).toHaveAttribute("aria-pressed", "true");
  await saved(page, () => said(page, "Ana", "Said yes").click());
  await saved(page, () => change.click());
  await expect(page.getByText("Rota changed. That’s all covered.")).toBeVisible();
  const on = (day: string) => page.getByRole("button", { name: new RegExp(`^(Warning)?(Keys and )?Till on ${day}, 9am to 5pm`) });
  await expect(on("Monday")).toContainText("Ben");
  if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: "Sun" }).click();
  await expect(on("Sunday")).toContainText("Ana");
  await expect(on("Sunday")).not.toContainText("Ben");
});

test("can ask just one person instead, even if it goes past their hours", async ({ page, isMobile }) => {
  const email = await start(page);
  addShifts(email);
  addSunday(email);
  fillHours(email);
  const dialog = page.getByRole("dialog");
  await page.goto(`/app/rota?week=${nextWeek}`);
  await page.getByRole("button", { name: "Someone’s out" }).click();
  await dialog.getByRole("button", { name: /^Ana/ }).click();
  await saved(page, () => dialog.getByRole("button", { name: "Find cover" }).click());
  await expect(panel(page).getByRole("heading", { name: "Fixed if 2 people say yes" })).toBeVisible();

  const one = panel(page).getByRole("group", { name: "Choose how to fix it" });
  await expect(one.getByRole("radio", { name: "Ask 2 people Keeps to every limit." })).toBeChecked();
  await expect(one.getByRole("radio", { name: /^Just ask Cal It’s 7 hours over their 1 that week\. Hasn’t said it’s OK to ask\.$/ })).toBeVisible();
  await one.getByRole("radio", { name: "Just ask Ben It’s 8 hours over their 8 that week." }).check();
  await expect(panel(page).getByRole("heading", { name: "Fixed if 1 person says yes" })).toBeVisible();
  await expect(panel(page).getByText("Everyone keeps their own shifts.")).toBeVisible();
  await expect(panel(page).getByRole("listitem").getByText("It’s 8 hours over their 8 that week.")).toBeVisible();
  await noSideways(page);

  // Their yes still counts after a reload, and nobody else needs asking.
  await saved(page, () => said(page, "Ben", "Said yes").click());
  await page.reload();
  await expect(said(page, "Ben", "Said yes")).toHaveAttribute("aria-pressed", "true");
  await expect(panel(page).getByText("Everyone has said yes.")).toBeVisible();
  await saved(page, () => panel(page).getByRole("button", { name: "Change the rota" }).click());
  await expect(page.getByText("Rota changed. That’s all covered.")).toBeVisible();
  const on = (day: string) => page.getByRole("button", { name: new RegExp(`^(Warning)?(Keys and )?Till on ${day}, 9am to 5pm`) });
  await expect(on("Monday")).toContainText("Ben");
  if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: "Sun" }).click();
  await expect(on("Sunday")).toContainText("Ben");
});

test("asks before it takes someone off their own shift, and adding someone fills the gap", async ({ page, isMobile }) => {
  const email = await start(page);
  addShifts(email);
  addSunday(email);
  fillHours(email);
  const dialog = page.getByRole("dialog");
  const findCover = async (length: string) => {
    await page.getByRole("button", { name: "Someone’s out" }).click();
    await dialog.getByRole("button", { name: /^Ana/ }).click();
    await dialog.getByText(length, { exact: true }).click();
    await saved(page, () => dialog.getByRole("button", { name: "Find cover" }).click());
  };
  await page.goto(`/app/rota?week=${nextWeek}`);

  // Ben has no hours left for Monday, unless Ana takes Sunday. They're only out on Monday.
  await findCover("Just this shift");
  await expect(panel(page).getByRole("heading", { name: "Fixed if 2 people say yes" })).toBeVisible();
  await expect(panel(page).getByText("Out for another shift, so only ask if they’re up to it.")).toHaveCount(1);
  await expect(page.getByText("Ana works Till on Sunday, 9am to 5pm, instead of Ben.")).toBeVisible();

  // Out all week, they can't. All that's left is to move the gap.
  await panel(page).getByRole("button", { name: /^Ana can come in/ }).click();
  await saved(page, () => page.getByRole("button", { name: "Yes, they can come in" }).click());
  await findCover("The rest of that week");
  await expect(panel(page).getByRole("heading", { name: "Nobody can cover this" })).toBeVisible();
  await panel(page).getByText(/^Other ways to fix it/).click();
  await panel(page).getByRole("radio", { name: "Ben Leaves Till on Sunday, 9am to 5pm empty" }).check();
  await expect(page.getByText("Ben comes off Till on Sunday, 9am to 5pm, and nobody takes it.")).toBeVisible();
  if (!isMobile) await expect(page.getByText("Ben comes off", { exact: true })).toBeVisible();
  await expect(panel(page).getByText("They come off Till on Sunday, 9am to 5pm, and nobody takes it.")).toBeVisible();
  await noSideways(page);
  await saved(page, () => said(page, "Ben", "Said yes").click());

  const change = panel(page).getByRole("button", { name: "Change the rota" });
  const check = page.getByRole("alertdialog", { name: "Take Ben off Till on Sunday, 9am to 5pm?" });
  await change.click();
  await expect(check).toBeVisible();
  await check.getByRole("button", { name: "Cancel" }).click();
  await expect(check).toHaveCount(0);
  await change.click();
  await saved(page, () => check.getByRole("button", { name: "Yes, leave it empty" }).click());
  await expect(page.getByText(/^Rota changed, with 2 shifts still open/)).toBeVisible();

  // Adding someone at that time fills the empty place. It isn't another shift.
  if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: "Sun" }).click();
  const sunday = page.getByRole("button", { name: /^(Warning)?(Keys and )?Till on Sunday, 9am to 5pm/ });
  await expect(sunday).toContainText("Nobody yet");
  await page.getByRole("button", { name: "Add shifts", exact: true }).click();
  const days = dialog.getByRole("group", { name: "Days" });
  for (const day of ["Monday", "Sunday"]) {
    const box = days.getByRole("checkbox", { name: day });
    if ((await box.isChecked()) !== (day === "Sunday")) await days.getByText(day.slice(0, 3), { exact: true }).click();
  }
  await dialog.getByRole("checkbox", { name: "Till" }).check();
  await dialog.getByRole("checkbox", { name: /^Cal/ }).check();
  await saved(page, () => dialog.getByRole("button", { name: "Add shifts" }).click());
  await expect(sunday).toHaveCount(1);
  await expect(sunday).toContainText("Cal");
  await expect(sunday).not.toContainText("Nobody yet");
});

test("the full history can be narrowed down by when cover was needed", async ({ page }) => {
  const email = await start(page);
  // Seven times: 1 hour, 3 days, 10 days, 60 days and 100 days ago, and two from last year.
  execFileSync("aws", [
    "amplifygen3", "local", "db", "query",
    `insert into incidents (team_id, opened_at, closed_at)
     select m.team_id, now() - make_interval(hours => h), now() - make_interval(hours => h) + interval '1 minute'
     from team_managers m join auth."user" u on u.id = m.user_id, unnest(array[1, 72, 240, 1440, 2400, 9000, 9100]) h
     where u.email = '${email}'`,
  ]);
  await page.reload();
  await page.getByRole("button", { name: "2 more" }).click();
  const popup = page.getByRole("dialog", { name: "When you needed cover" });
  const rows = popup.getByRole("listitem");
  await expect(popup.getByText("The last 7 times")).toBeVisible();
  await expect(rows).toHaveCount(7);
  for (const [period, count, words] of [
    ["Past 24 hours", 1, "1 time in the past 24 hours"],
    ["Past week", 2, "2 times in the past week"],
    ["Past 2 weeks", 3, "3 times in the past 2 weeks"],
    ["Past 90 days", 4, "4 times in the past 90 days"],
    ["Any time", 7, "The last 7 times"],
  ] as const) {
    await popup.getByLabel("Show", { exact: true }).selectOption(period);
    await expect(rows).toHaveCount(count);
    await expect(popup.getByText(words)).toBeVisible();
  }
  await noSideways(page);
});
