import { expect, test } from "@playwright/test";
import { addDays } from "../../src/rota/time";
import { backendUrl } from "../local-backend";
import { addShifts, nextWeek, saved, start } from "./cornerCafe";

test.skip(!backendUrl, "Needs the local backend: run `aws amplifygen3 local run` first.");

test("finds the weak spots in a saved week, and changes nothing", async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  addShifts(await start(page));
  await page.goto(`/app/rota?week=${nextWeek}`);
  const week = page.getByRole("region", { name: "The week" });
  const findWeakSpots = page.getByRole("button", { name: /weak spots$/i });

  // Something to undo afterwards, which also leaves a place empty.
  const monday = week.getByRole("button", { name: /^Till on Monday, 9am to 5pm/ });
  const sheet = page.getByRole("dialog");
  await monday.click();
  // A finger's first tap is for dragging its ends.
  if (isMobile && !(await sheet.count())) await monday.click();
  await sheet.getByLabel("Empty places to fill later").fill("1");
  await saved(page, () => sheet.getByRole("button", { name: "Save changes" }).click());
  await expect(monday).toContainText("Nobody yet");

  let sent = 0;
  page.on("request", (request) => request.method() !== "GET" && sent++);
  await findWeakSpots.click();
  const results = page.getByRole("region", { name: "Results" });
  await expect(results.getByRole("heading", { name: "1 weak spot" })).toBeVisible();
  await expect(results).toContainText("We tried each person being out on each day they work. That’s 2 tests.");
  await expect(results).toContainText("1 place needs someone already, so it isn’t part of this test.");
  const training = results.getByRole("region", { name: "Training that would help" });
  await expect(training).toContainText("One more person with Keys");
  await expect(training).toContainText("Clears 1 of 1 weak spot. It could be: Ben, Cal");

  // Nobody else has keys.
  const spot = results.getByRole("button", { name: /Keys on Tuesday, 9am to 5pm, has no backup/ });
  await expect(spot).toContainText("If Ana’s out");
  await spot.click();
  const detail = page.getByRole("region", { name: "What would happen" });
  await expect(page.getByRole("heading", { name: "What if Ana was out on Tuesday? Nobody could cover." })).toBeVisible();
  await expect(detail).toContainText("This is only a test. The real rota hasn’t changed.");
  await expect(detail).toContainText("Doesn’t have Keys: Ben, Cal");
  await detail.getByRole("button", { name: "Back to results" }).click();

  // Every name on the chart can be pressed, even where one call fixes it.
  if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: "Mon" }).click();
  await week.getByRole("button", { name: /^Ana\b.*One call fixes it/ }).click();
  await expect(page.getByText("Ben works Till on Monday, 9am to 5pm, instead of Ana.")).toBeVisible();
  await expect(detail).toContainText("You’d need a yes from Ben.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  // The rota is as it was, and the change from before can still be undone.
  await page.getByRole("button", { name: "Back to the rota" }).click();
  await expect(monday).toContainText("Ana");
  expect(sent).toBe(0);
  await saved(page, () => page.getByRole("button", { name: "Undo" }).click());
  await expect(monday).not.toContainText("Nobody yet");
  await expect(monday).toContainText("Ana");

  // A week with nobody on it has nothing to test.
  await page.goto(`/app/rota?week=${addDays(nextWeek, 7)}`);
  await expect(page.getByText("Nothing planned yet")).toBeVisible();
  await expect(findWeakSpots).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("can be stopped, and started again", async ({ page }) => {
  // Nothing is tested until it's let go, so there's time to cancel.
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: unknown) {
      addEventListener("let-go", () => post.call(this, message), { once: true });
    };
  });
  addShifts(await start(page));
  await page.goto(`/app/rota?week=${nextWeek}`);
  await page.getByRole("button", { name: /weak spots$/i }).click();
  const results = page.getByRole("region", { name: "Results" });
  await expect(results).toContainText("0 of 2 tests done.");
  await results.getByRole("button", { name: "Cancel" }).click();
  await expect(results).toContainText("You stopped this test, so the results aren’t complete.");

  await results.getByRole("button", { name: "Test again" }).click();
  await expect(results.getByRole("heading", { name: "Testing the week" })).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event("let-go")));
  await expect(results.getByRole("heading", { name: "1 weak spot" })).toBeVisible();
  await expect(results).not.toContainText("You stopped this test");
});
