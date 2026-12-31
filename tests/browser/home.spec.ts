import { expect, test, type Locator, type Page } from "@playwright/test";

const grey = "rgb(148, 148, 148)";
const ink = "rgb(20, 20, 20)";

const words = (page: Page) => page.locator(".scroll-darken").first().locator("span");
const rota = (page: Page) => page.getByRole("region", { name: "Friday, 6am" });

/** Puts the top of something this far down the screen: 0 is the top edge, 1 is the bottom. */
const scrollTo = (thing: Locator, down: number) =>
  thing.evaluate((element, share) => {
    const top = element.getBoundingClientRect().top + window.scrollY - window.innerHeight * share;
    window.scrollTo({ top, behavior: "instant" });
  }, down);

test("a statement darkens word by word as it scrolls up", async ({ page }) => {
  await page.goto("/");
  const first = words(page).first();
  const last = words(page).last();
  await expect(first).toHaveCSS("color", grey);

  await scrollTo(first, 0.55);
  await expect(first).toHaveCSS("color", ink);
  await expect(last).toHaveCSS("color", grey);

  await scrollTo(first, 0);
  await expect(last).toHaveCSS("color", ink);
});

test("the rota waits for the button, then repairs itself", async ({ page }) => {
  await page.goto("/");
  const story = rota(page).getByRole("status");
  await expect(story).toHaveText("Sam can’t come in. Who can open up?");

  await scrollTo(rota(page), 0.1);
  await page.waitForTimeout(1_500);
  await expect(story).toHaveText("Sam can’t come in. Who can open up?");

  await rota(page).getByRole("button", { name: "Sam’s out" }).click();
  await expect(story).toHaveText("Jo opens up. That’s two people to call.", { timeout: 10_000 });

  await rota(page).getByRole("button", { name: "Put Sam back" }).click();
  await expect(story).toHaveText("Sam can’t come in. Who can open up?");
});

test("each picture waits until it's in view, then plays to the end", async ({ page }) => {
  await page.goto("/");
  const picture = page.locator("#how li").nth(1).locator("[aria-hidden=true]").first();
  const states = () =>
    picture.evaluate((element) => [
      ...new Set(element.getAnimations({ subtree: true }).map(({ playState }) => playState)),
    ]);
  await expect.poll(states).toEqual(["paused"]);

  await scrollTo(picture, 0.3);
  await expect.poll(states, { timeout: 10_000 }).toEqual(["finished"]);
});

test("the giant name springs up each time someone reaches the bottom", async ({ page }) => {
  await page.goto("/");
  const letter = page.locator("footer .play-rise").last();
  const state = () => letter.evaluate((element) => element.getAnimations()[0].playState);
  const scroll = (top: number) =>
    page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), top);

  for (let visit = 0; visit < 2; visit++) {
    await expect.poll(state).toBe("paused");
    await scroll(1_000_000);
    await expect.poll(state).toBe("finished");
    await scroll(0);
  }
});

test("nothing moves for anyone who has asked for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(words(page).last()).toHaveCSS("color", ink);

  await scrollTo(rota(page), 0.1);
  await page.waitForTimeout(1_500);
  await expect(rota(page).getByRole("button", { name: "Sam’s out" })).toBeVisible();
  // The line under the top bar follows the scrollbar, and doesn't move.
  const moving = await page.evaluate(() =>
    document
      .getAnimations()
      .map((animation) => (animation as CSSAnimation).animationName)
      .filter((name) => name !== "line-on-scroll"),
  );
  expect(moving).toEqual([]);
});
