import { expect, test, type Page } from "@playwright/test";

const reply = (page: Page, name: string, answer: string) =>
  page.getByRole("group", { name: `What ${name} said` }).getByRole("button", { name: answer });
const bar = (page: Page, name: RegExp) => page.getByRole("button", { name });

test("breaks the rota, hears a no, then changes it, with no network", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/demo", { waitUntil: "networkidle" });
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await context.setOffline(true);

  await page.getByRole("button", { name: /^Sam’s out on Wednesday/ }).click();
  await expect(page.getByRole("heading", { name: "Fixed if 3 people say yes" })).toBeVisible();
  await expect(bar(page, /^Jo, Wednesday, opening.*was Sam’s/)).toBeAttached();

  await expect(page.getByText("Morgan works in the kitchen instead of Jo.")).toBeVisible();

  await reply(page, "Jo", "Said yes").click();
  await reply(page, "Ash", "Said no").click();
  await expect(page.getByRole("group", { name: "What Ash said" })).toHaveCount(0);
  await expect(reply(page, "Jo", "Said yes")).toHaveAttribute("aria-pressed", "true");

  const apply = page.getByRole("button", { name: "Change the rota" });
  await expect(apply).toHaveAttribute("aria-disabled", "true");
  for (const group of await page.getByRole("group", { name: /^What .* said$/ }).all())
    await group.getByRole("button", { name: "Said yes" }).click();
  await apply.click();
  await expect(page.getByRole("heading", { name: /^Covered in/ })).toBeVisible();
  await expect(bar(page, /^Jo, Wednesday, opening, 7am to 2pm$/)).toBeAttached();

  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test("marks someone out by keyboard alone, then undoes it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/demo", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Sam: mark as out/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Sam" })).toBeVisible();
  await page.getByRole("radio", { name: "The rest of the week" }).focus();
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "Sam’s out", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Who to call" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("heading", { name: "Who can’t come in?" })).toBeVisible();
});

test("says why when nobody can cover, and shows the gap", async ({ page }) => {
  await page.goto("/demo", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Sam’s out on Tuesday/ }).click();
  await expect(page.getByRole("heading", { name: "Nobody can cover this" })).toBeVisible();
  await expect(page.getByText("Would get less than 11 hours’ rest: Priya")).toBeVisible();
  await page.getByRole("button", { name: "Leave it open" }).click();
  await expect(page.getByRole("heading", { name: "1 shift still open" })).toBeVisible();
  await expect(bar(page, /^Nobody, Tuesday, opening.*needs cover/)).toBeAttached();
});

test("survives chaos", async ({ page }) => {
  await page.goto("/demo", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Cause chaos" }).click();
  await expect(page.getByRole("heading", { name: /^Fixed if|part of it|Nobody can/ })).toBeVisible();
  await expect(page.getByText(/ is out$/)).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("doesn't wait for an old search after undo", async ({ page }) => {
  await page.goto("/demo", { waitUntil: "networkidle" });
  for (let i = 0; i < 4; i++) {
    await page.getByRole("button", { name: "Cause chaos" }).click();
    await page.getByRole("button", { name: "Undo" }).click();
  }
  await page.getByText("Alex’s out on Monday").click();
  await expect(page.getByRole("heading", { name: "Fixed if 1 person says yes" })).toBeVisible({ timeout: 4000 });
});
