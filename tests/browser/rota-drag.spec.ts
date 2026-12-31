import { expect, test, type Locator, type Page } from "@playwright/test";
import { backendUrl } from "../local-backend";
import { nextWeek, saved, start } from "./cornerCafe";

test.skip(!backendUrl, "Needs the local backend: run `aws amplifygen3 local run` first.");

type Point = [x: number, y: number];

const lane = (page: Page, day: number) => page.locator(`[data-lane="${day}"]`);
const person = (page: Page, name: string) =>
  page.getByRole("region", { name: "Team" }).getByRole("button", { name: new RegExp(`^${name}`) });
const shift = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const hold = (page: Page) => page.getByRole("status").filter({ hasText: "Now choose their shifts" });

/** The middle of something, or that far across and down it. */
async function on(what: Locator, across = 0.5, down = 0.5): Promise<Point> {
  await what.scrollIntoViewIfNeeded();
  const box = (await what.boundingBox())!;
  return [box.x + box.width * across, box.y + box.height * down];
}
/** The point for an hour on a day, near the bottom where nothing is in the way. */
async function time(page: Page, day: number, hour: number): Promise<Point> {
  const box = lane(page, day);
  const [from, to] = await box.evaluate((e) => [Number(e.dataset.from), Number(e.dataset.to)]);
  return on(box, (hour * 60 - from) / (to - from), 0.92);
}
async function drag(page: Page, from: Point, to: Point, { holding }: { holding?: string } = {}) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0] + 6, from[1] + 6);
  if (holding) await page.keyboard.down(holding);
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();
  if (holding) await page.keyboard.up(holding);
}

/** Waits for the page to scroll by itself, and then stop. */
async function scrolled(page: Page) {
  const start = await page.evaluate(() => scrollY);
  let last = start;
  const stopped = async () => {
    const [before, now] = [last, await page.evaluate(() => scrollY)];
    last = now;
    return now !== start && now === before;
  };
  await expect.poll(stopped).toBe(true);
}

test("makes a rota with the mouse", async ({ page, isMobile }) => {
  test.skip(isMobile, "Phones are below.");
  await start(page);
  await page.goto(`/app/rota?week=${nextWeek}`);
  const menu = page.getByRole("menu");

  // Ben only has one skill, so his shift is ready as soon as he's dropped.
  await drag(page, await on(person(page, "Ben")), await time(page, 0, 9));
  await expect(shift(page, "Till on Monday, 9am to 5pm Ben")).toBeVisible();
  await expect(person(page, "Ben")).toContainText("8 of 40 hours");
  // Ana could be there for either skill.
  await drag(page, await on(person(page, "Ana")), await time(page, 1, 10));
  await menu.getByRole("menuitem", { name: "Keys" }).click();
  await expect(shift(page, "Keys on Tuesday, 10am to 6pm Ana")).toBeVisible();

  // Dropping a name on a shift adds them to it. Dragging a name off leaves a place to fill.
  await drag(page, await on(person(page, "Ana")), await on(shift(page, /^Till on Monday/)));
  await expect(shift(page, "Till on Monday, 9am to 5pm Ana Ben")).toBeVisible();
  const tag = (day: number, name: string) => lane(page, day).locator("[data-place]", { hasText: name });
  await saved(page, async () => drag(page, await on(tag(0, "Ben")), await on(shift(page, /^Keys on Tuesday/))));
  await expect(shift(page, /^Till on Monday, 9am to 5pm Ana$/)).toBeVisible();
  await expect(shift(page, "Keys on Tuesday, 10am to 6pm Warning Ben Ana")).toBeVisible();
  await page.reload();
  await saved(page, async () => drag(page, await on(tag(1, "Ben")), await on(page.getByRole("heading", { name: "Team" }))));
  await expect(shift(page, "Keys on Tuesday, 10am to 6pm Nobody yet Ana")).toBeVisible();

  // Nobody can be in two places at once, and letting go says so.
  await drag(page, await on(person(page, "Ana")), await time(page, 1, 12));
  await expect(page.getByText("Ana is already working at that time on Tuesday.").last()).toBeVisible();
  await expect(menu).toHaveCount(0);

  // A whole shift moves, stretches and copies.
  await drag(page, await on(shift(page, /^Till on Monday/), 0.75, 0.2), await time(page, 2, 15));
  await expect(shift(page, "Till on Wednesday, 9am to 5pm Ana")).toBeVisible();
  await drag(page, await on(shift(page, /^Till on Wednesday/), 0.995), await time(page, 2, 19.5));
  await expect(shift(page, "Till on Wednesday, 9am to 7:30pm Ana")).toBeVisible();
  await drag(page, await on(shift(page, /^Till on Wednesday/), 0.5, 0.2), await time(page, 3, 14.25), { holding: "Alt" });
  await expect(shift(page, "Till on Thursday, 9am to 7:30pm Ana")).toBeVisible();
  await expect(shift(page, "Till on Wednesday, 9am to 7:30pm Ana")).toBeVisible();

  // An empty time can be drawn on, or just pressed.
  await drag(page, await time(page, 4, 8), await time(page, 4, 12));
  await menu.getByRole("menuitem", { name: "Till" }).click();
  await expect(shift(page, "Till on Friday, 8am to 12pm Nobody yet")).toBeVisible();
  await page.mouse.click(...(await time(page, 5, 9.2)));
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(lane(page, 5).locator("[data-shift]")).toHaveCount(0);

  // Escape puts something back where it was.
  await page.mouse.move(...(await on(person(page, "Ben"))));
  await page.mouse.down();
  await page.mouse.move(...(await time(page, 5, 9)), { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(lane(page, 5).locator("[data-shift]")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // A day can be copied, and everything can be undone.
  await page.getByRole("button", { name: "Copy Friday" }).click();
  await menu.getByRole("menuitem", { name: "Every other day" }).click();
  const mornings = page.locator("[data-shift]", { hasText: "8am to 12pm" });
  await expect(mornings).toHaveCount(7);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(mornings).toHaveCount(1);
  await saved(page, () => page.getByRole("button", { name: "Undo" }).click());
  await expect(mornings).toHaveCount(0);

  await page.reload();
  await expect(page.locator("[data-shift]")).toHaveCount(3);
  await expect(shift(page, "Keys on Tuesday, 10am to 6pm Nobody yet Ana")).toBeVisible();
  await expect(shift(page, "Till on Wednesday, 9am to 7:30pm Ana")).toBeVisible();
  await expect(shift(page, "Till on Thursday, 9am to 7:30pm Ana")).toBeVisible();
});

test("puts someone on several shifts by picking their name", async ({ page, isMobile }) => {
  await start(page);
  await page.goto(`/app/rota?week=${nextWeek}`);
  const show = async (day: string) => {
    if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: day }).tap();
  };
  const press = async (what: Locator) => (isMobile ? what.tap() : what.click());
  const empty = async (day: number) =>
    isMobile ? page.getByRole("button", { name: "Add a shift" }).tap() : page.mouse.click(...(await time(page, day, 9)));

  await press(person(page, "Ana"));
  await expect(person(page, "Ana")).toHaveAttribute("aria-pressed", "true");
  await expect(hold(page)).toHaveCount(1);
  // The skill is only asked for once.
  await empty(0);
  await page.getByRole("menuitem", { name: "Till" }).click();
  await expect(shift(page, "Till on Monday, 9am to 5pm Ana")).toBeVisible();
  await show("Tue");
  await empty(1);
  await expect(shift(page, "Till on Tuesday, 9am to 5pm Ana")).toBeVisible();
  // Someone else joins with one press, and leaves with another.
  await press(person(page, "Ben"));
  await press(shift(page, /^Till on Tuesday/));
  await expect(shift(page, "Till on Tuesday, 9am to 5pm Ana Ben")).toBeVisible();
  await press(shift(page, /^Till on Tuesday/));
  await expect(shift(page, /^Till on Tuesday, 9am to 5pm Ana$/)).toBeVisible();
  // It works from the keyboard too.
  await shift(page, /^Till on Tuesday/).focus();
  await saved(page, () => page.keyboard.press("Enter"));
  await expect(shift(page, "Till on Tuesday, 9am to 5pm Ana Ben")).toBeVisible();
  await press(page.getByRole("button", { name: "Done" }));
  await expect(person(page, "Ben")).toHaveAttribute("aria-pressed", "false");
  // With nobody picked, a shift opens again.
  await press(shift(page, /^Till on Tuesday/));
  await expect(page.getByRole("dialog", { name: "Change shift" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await show("Tue");
  await expect(shift(page, "Till on Tuesday, 9am to 5pm Ana Ben")).toBeVisible();
});

test("a finger can drag a name onto a shift, and still scroll the page", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Only for touch screens.");
  await start(page);
  await page.goto(`/app/rota?week=${nextWeek}`);
  const touch = await page.context().newCDPSession(page);
  const swipe = async ([x, y]: Point, [toX, toY]: Point) => {
    const send = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
    await send("touchStart", [x, y]);
    for (let step = 1; step <= 8; step++) await send("touchMove", [x + ((toX - x) * step) / 8, y + ((toY - y) * step) / 8]);
    await send("touchEnd");
  };
  const add = page.getByRole("button", { name: "Add a shift" });
  await swipe(await on(person(page, "Ben")), await on(add));
  await expect(shift(page, "Till on Monday, 9am to 5pm Ben")).toBeVisible();
  await swipe(await on(person(page, "Ana")), await on(shift(page, /^Till on Monday/)));
  await expect(shift(page, "Till on Monday, 9am to 5pm Ana Ben")).toBeVisible();

  // A swipe that starts on a shift moves the page, not the shift.
  const from = await on(shift(page, /^Till on Monday/));
  const before = await page.evaluate(() => scrollY);
  await swipe(from, [from[0], from[1] - 150]);
  await expect.poll(() => page.evaluate(() => scrollY)).not.toBe(before);
  await expect(shift(page, "Till on Monday, 9am to 5pm Ana Ben")).toHaveCount(1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("reaches days that aren't in view while something is held", async ({ page, isMobile }) => {
  await start(page);
  await page.setViewportSize({ width: isMobile ? 390 : 1440, height: 600 });
  await page.goto(`/app/rota?week=${nextWeek}`);
  if (isMobile) {
    // Holding a name over another day shows that day.
    const touch = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
    const wednesday = page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: "Wed" });
    // So close to the team that holding something there would scroll the page, on anything else.
    const strip = (await page.getByRole("region", { name: "Team" }).boundingBox())!;
    await wednesday.evaluate((button, y) => scrollBy(0, button.getBoundingClientRect().bottom - y), strip.y - 10);
    const [x, y] = await on(person(page, "Ben"));
    await send("touchStart", [x, y]);
    for (const up of [15, 30, 45]) await send("touchMove", [x, y - up]);
    await send("touchMove", await on(wednesday));
    await expect(page.getByRole("heading", { name: "Wednesday" })).toBeVisible();
    // Holding it just above the team scrolls down to the rest of the day.
    await send("touchMove", [x, strip.y - 10]);
    await scrolled(page);
    await send("touchMove", await on(page.getByRole("button", { name: "Add a shift" })));
    await send("touchEnd");
    await expect(shift(page, "Till on Wednesday, 9am to 5pm Ben")).toBeVisible();
    return;
  }
  // Holding it at the bottom of the screen scrolls down to Sunday.
  const [x] = await time(page, 0, 9);
  await page.evaluate(() => scrollTo(0, 0));
  await page.mouse.move(...(await on(person(page, "Ben"))));
  await page.mouse.down();
  await page.mouse.move(x, 590, { steps: 5 });
  await expect(page.getByRole("heading", { name: "Sunday" })).toBeInViewport({ ratio: 1 });
  const box = (await lane(page, 6).boundingBox())!;
  await page.mouse.move(x, box.y + 20);
  await page.mouse.up();
  await expect(shift(page, "Till on Sunday, 9am to 5pm Ben")).toBeVisible();
});

test("won't save over another manager's change", async ({ page, isMobile }) => {
  test.skip(isMobile, "The same on every screen.");
  await start(page);
  await page.goto(`/app/rota?week=${nextWeek}`);
  await saved(page, async () => drag(page, await on(person(page, "Ben")), await time(page, 0, 9)));
  const other = await page.context().newPage();
  await other.goto(`/app/rota?week=${nextWeek}`);
  await saved(other, async () => drag(other, await on(shift(other, /^Till on Monday/), 0.5, 0.2), await time(other, 1, 13)));
  await expect(shift(other, "Till on Tuesday, 9am to 5pm Ben")).toBeVisible();

  // This page still has it on Monday.
  await drag(page, await on(shift(page, /^Till on Monday/), 0.5, 0.2), await time(page, 3, 13));
  await expect(page.getByText(/^That shift was changed somewhere else/).last()).toBeVisible();
  // Now it shows what the other manager did.
  await expect(shift(page, "Till on Tuesday, 9am to 5pm Ben")).toBeVisible();
});
