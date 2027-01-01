import { expect, test } from "@playwright/test";
import { addDays } from "../../src/rota/time";
import { backendUrl } from "../local-backend";
import { nextWeek as week, saved, start } from "./cornerCafe";

test.skip(!backendUrl, "Needs the local backend: run `aws amplifygen3 local run` first.");

test("plans a week, checks it, and copies it to the next", async ({ page, isMobile }) => {
  await start(page);
  const press = (name: string | RegExp) => page.getByRole("button", { name }).click();
  const sheet = page.getByRole("dialog");
  const line = page.getByRole("region", { name: "Needs attention" });
  /** Everything that needs attention: the line above the week, or the pop-up with the rest. */
  const problems = async () => {
    const all = line.getByRole("button", { name: /^See all/ });
    if (!(await all.count())) return line.innerText();
    await all.click();
    const popup = page.getByRole("dialog", { name: "Needs attention" });
    const text = (await popup.getByRole("listitem").allInnerTexts()).join("\n");
    await popup.getByRole("button", { name: "Close" }).click();
    await expect(popup).toHaveCount(0);
    return text;
  };
  /** Phones show one day at a time. */
  const show = async (day: string) => {
    if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: day.slice(0, 3) }).click();
  };

  await page.goto(`/app/rota?week=${week}`);
  await expect(page.getByText("Nothing planned yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy last week" })).toHaveCount(0);
  await press("Add shifts");
  const skill = (name: string) => sheet.getByRole("group", { name: "Skills needed" }).getByRole("checkbox", { name });
  await expect(skill("Keys")).toBeChecked();
  await skill("Keys").uncheck();
  await skill("Till").check();
  await sheet.getByText("Tue", { exact: true }).click();
  await sheet.getByRole("button", { name: "Add shifts" }).click();
  await expect(sheet.getByText("Choose someone, or add an empty place.")).toBeVisible();
  await sheet.getByLabel("Ana").check();
  await saved(page, () => sheet.getByRole("button", { name: "Add shifts" }).click());
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Till on Monday, 9am to 5pm Ana" })).toBeVisible();
  await expect(line).toContainText("Every shift is filled, and nothing breaks a rule.");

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
  await skill("Keys").check();
  await skill("Till").uncheck();
  await sheet.getByLabel("Ben").check();
  // Starting earlier would put Ana in two places. Ben has no keys, but that's only a warning.
  await sheet.getByLabel("Ana").check();
  await sheet.getByLabel("Starts").fill("16:00");
  await sheet.getByRole("button", { name: "Add shifts" }).click();
  await expect(sheet.getByText("Ana is already working at that time on Monday.")).toBeVisible();
  await sheet.getByLabel("Ana").uncheck();
  await sheet.getByRole("button", { name: "Add shifts" }).click();
  await expect(sheet).toHaveCount(0);
  const wrong = await problems();
  expect(wrong).toContain("Ben doesn’t have Keys, for Monday from 4pm to 6pm");
  expect(wrong).not.toContain("Nobody is working");

  // Changing one shift leaves the other days alone.
  await show("Tuesday");
  await press(/^Keys on Tuesday/);
  await sheet.getByLabel("Ben").uncheck();
  await sheet.getByLabel("Ana").check();
  await sheet.getByLabel("Starts").fill("17:00");
  await sheet.getByLabel("Empty places to fill later").fill("1");
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: /^Keys on Tuesday, 5pm to 6pm.*Nobody yet.*Ana/ })).toBeVisible();
  expect(await problems()).toContain("Keys on Tuesday, 5pm to 6pm, needs someone");
  await show("Monday");
  await press(/^Keys on Monday/);
  const keys = page.getByRole("button", { name: /^Keys on Monday/ });
  await saved(page, () => sheet.getByRole("button", { name: "Remove shift" }).click());
  await expect(keys).toHaveCount(0);
  // Removing it by mistake is easy to put right.
  await saved(page, () => press("Undo"));
  await expect(keys).toBeVisible();
  await press(/^Keys on Monday/);
  await saved(page, () => sheet.getByRole("button", { name: "Remove shift" }).click());
  await expect(keys).toHaveCount(0);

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
  await expect(line).toBeVisible();
  expect(await problems()).toContain("Ana is away on Monday, but is on Till from 9am to 5pm");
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

test("a shift can need several skills, which its people have between them", async ({ page, isMobile }) => {
  await start(page);
  await page.goto(`/app/rota?week=${week}`);
  const sheet = page.getByRole("dialog");
  await page.getByRole("button", { name: "Add shifts" }).click();
  await sheet.getByRole("checkbox", { name: "Keys", exact: true }).check();
  await sheet.getByRole("checkbox", { name: "Till", exact: true }).check();
  await sheet.getByRole("checkbox", { name: "Ben" }).check();
  await expect(sheet.getByText("Nobody you’ve picked has Keys.")).toBeVisible();
  await saved(page, () => sheet.getByRole("button", { name: "Add shifts" }).click());
  const both = page.locator("[data-shift]", { hasText: "Keys and Till" });
  await expect(both).toContainText("Ben");
  await expect(page.getByText("Nobody on Keys and Till on Monday, 9am to 5pm, has Keys").first()).toBeVisible();

  // Ana has keys, so between them they have everything.
  const open = async () => {
    await both.click();
    // A finger's first tap is for dragging its ends.
    if (isMobile && !(await sheet.count())) await both.click();
  };
  await open();
  await sheet.getByRole("checkbox", { name: "Ana" }).check();
  await expect(sheet.getByText(/^Nobody you’ve picked/)).toHaveCount(0);
  await saved(page, () => sheet.getByRole("button", { name: "Save changes" }).click());
  await expect(page.getByText(/^Nobody on Keys and Till/)).toHaveCount(0);

  // A shift has to need something.
  await open();
  for (const name of ["Keys", "Till"]) await sheet.getByRole("checkbox", { name, exact: true }).uncheck();
  await sheet.getByRole("button", { name: "Save changes" }).click();
  await expect(sheet.getByText("Choose at least one skill.")).toBeVisible();
  await page.keyboard.press("Escape");

  // The next one starts with the same skills.
  await page.getByRole("button", { name: "Add shifts" }).click();
  for (const name of ["Keys", "Till"]) await expect(sheet.getByRole("checkbox", { name, exact: true })).toBeChecked();
});

test("opening hours changed as soon as they appear are saved, even on a slow connection", async ({ page }) => {
  await start(page);
  // The page arrives at once, but the code that makes it work doesn't.
  await page.route("**/*.js*", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await page.goto("/app/settings", { waitUntil: "commit" });
  const closes = page.getByLabel("Monday: closes");
  const form = page.locator("fieldset", { has: closes });
  await expect(form).toHaveCSS("opacity", "0.5");
  await expect(closes).toHaveCSS("opacity", "1"); // Or it would be faded twice.
  await closes.fill("18:00"); // Waits until it can be changed, as a person would have to.
  await page.getByRole("button", { name: "Save opening hours" }).click();
  await expect(page.getByText("Opening hours saved")).toBeVisible();
  await expect(form).toHaveCSS("opacity", "1");
  await page.unrouteAll({ behavior: "wait" });
  await page.reload();
  await expect(closes).toHaveValue("18:00");
});
