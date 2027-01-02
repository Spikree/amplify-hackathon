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
/**
 * The point for an hour on a day, beside its shifts. Time runs across a wide screen, and down a
 * narrow one, which is scrolled so that nothing covers it.
 */
async function time(page: Page, day: number, hour: number): Promise<Point> {
  const box = lane(page, day);
  await expect(box).toBeVisible();
  const [from, to] = await box.evaluate((e) => [Number(e.dataset.from), Number(e.dataset.to)]);
  const share = (hour * 60 - from) / (to - from);
  if (page.viewportSize()!.width >= 1024) return on(box, share, 0.92);
  await box.evaluate((e, share) => {
    const { top, height } = e.getBoundingClientRect();
    scrollBy({ top: top + height * share - innerHeight * 0.45, behavior: "instant" });
  }, share);
  const { x, y, width, height } = (await box.boundingBox())!;
  return [x + width - 8, y + height * share];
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

/** A finger on the screen. Playwright can only tap with one. */
async function aFinger(page: Page) {
  const session = await page.context().newCDPSession(page);
  let at: Point = [0, 0];
  const send = (type: "touchStart" | "touchMove" | "touchEnd") =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: at[0], y: at[1] }] });
  const finger = {
    down: (point: Point) => ((at = point), send("touchStart")),
    /** Slides there, a little at a time like a real one. */
    async to([x, y]: Point) {
      const [fromX, fromY] = at;
      for (let step = 1; step <= 8; step++) {
        at = [fromX + ((x - fromX) * step) / 8, fromY + ((y - fromY) * step) / 8];
        await send("touchMove");
      }
    },
    by: (x: number, y: number) => finger.to([at[0] + x, at[1] + y]),
    up: () => send("touchEnd"),
    async swipe(from: Point, to: Point) {
      await finger.down(from);
      await finger.to(to);
      await finger.up();
    },
  };
  return finger;
}

/** How tall an hour is on a narrow screen, unless there are very short shifts. */
const HOUR = 48;
/** Takes hold of one end of the shift that was tapped, where nothing covers it, and drags it. */
async function pull(page: Page, finger: Awaited<ReturnType<typeof aFinger>>, end: "from" | "to", hours: number) {
  const handle = page.locator(`[data-end="${end}"]`);
  await handle.evaluate((e) => scrollBy({ top: e.getBoundingClientRect().top - innerHeight * 0.45, behavior: "instant" }));
  await finger.down(await on(handle));
  await finger.by(0, hours * HOUR);
}

/** Waits for the page to scroll away from where it was, and then stop. */
async function scrolled(page: Page, start?: number) {
  start ??= await page.evaluate(() => scrollY);
  let last = start;
  const stopped = async () => {
    const [before, now] = [last, await page.evaluate(() => scrollY)];
    last = now;
    return now !== start && now === before;
  };
  await expect.poll(stopped).toBe(true);
}

/** Ticks these skills for a new shift, and no others. */
async function chooseSkills(page: Page, ...names: string[]) {
  for (const choice of await page.getByRole("menuitemcheckbox").all()) {
    const wanted = names.includes((await choice.innerText()).trim());
    if (((await choice.getAttribute("aria-checked")) === "true") !== wanted) await choice.click();
  }
  await page.getByRole("menuitem", { name: "Add shift" }).click();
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
  await chooseSkills(page, "Keys");
  await expect(shift(page, "Keys on Tuesday, 10am to 6pm Ana")).toBeVisible();

  // Dropping a name on a shift adds them to it. Dragging a name off leaves a place to fill.
  await drag(page, await on(person(page, "Ana")), await on(shift(page, /^Till on Monday/)));
  await expect(shift(page, "Till on Monday, 9am to 5pm Ana Ben")).toBeVisible();
  const tag = (day: number, name: string) => lane(page, day).locator("[data-place]", { hasText: name });
  await saved(page, async () => drag(page, await on(tag(0, "Ben")), await on(shift(page, /^Keys on Tuesday/))));
  await expect(shift(page, /^Till on Monday, 9am to 5pm Ana$/)).toBeVisible();
  await expect(shift(page, "Keys on Tuesday, 10am to 6pm Warning Ben Ana")).toBeVisible();
  // That might have been the answer to the change before.
  await expect(page.getByText("Saving…")).toHaveCount(0);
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
  await chooseSkills(page, "Till");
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

test("a mouse can use a narrow window too", async ({ page, isMobile }) => {
  test.skip(isMobile, "Only for a mouse.");
  await start(page);
  await page.setViewportSize({ width: 600, height: 900 });
  await page.goto(`/app/rota?week=${nextWeek}`);
  const [x, nine] = await time(page, 0, 9);
  /** A point on the shift, that many hours after 9am. */
  const at = (hours: number): Point => [x - 200, nine + hours * HOUR];

  // Time runs down it, so that's the way to draw, stretch and move.
  await drag(page, [x, nine], [x, nine + 4 * HOUR]);
  await chooseSkills(page, "Till");
  await expect(shift(page, "Till on Monday, 9am to 1pm Nobody yet")).toBeVisible();
  const [across, down] = at(4);
  await drag(page, [across, down - 3], at(6));
  await expect(shift(page, "Till on Monday, 9am to 3pm Nobody yet")).toBeVisible();
  await drag(page, at(2), at(3));
  const first = shift(page, "Till on Monday, 10am to 4pm Nobody yet");
  await expect(first).toBeVisible();

  // Copying it leaves the first one where it is.
  const before = await first.boundingBox();
  await page.mouse.move(...at(2));
  await page.mouse.down();
  await page.keyboard.down("Alt");
  await page.mouse.move(...at(4), { steps: 5 });
  await expect(page.locator("p", { hasText: "12pm to 6pm" })).toBeVisible();
  expect(await first.boundingBox()).toEqual(before);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(shift(page, "Till on Monday, 12pm to 6pm Nobody yet")).toBeVisible();
  await expect(first).toBeVisible();
});

test("puts someone on several shifts by picking their name", async ({ page, isMobile }) => {
  await start(page);
  await page.goto(`/app/rota?week=${nextWeek}`);
  const show = async (day: string) => {
    if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: day }).tap();
  };
  const press = async (what: Locator) => (isMobile ? what.tap() : what.click());
  const empty = async (day: number) =>
    isMobile ? page.touchscreen.tap(...(await time(page, day, 9))) : page.mouse.click(...(await time(page, day, 9)));

  await press(person(page, "Ana"));
  await expect(person(page, "Ana")).toHaveAttribute("aria-pressed", "true");
  await expect(hold(page)).toHaveCount(1);
  // The skill is only asked for once.
  await empty(0);
  await chooseSkills(page, "Till");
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
  // With nobody picked, a shift opens again. A finger's first tap is for changing its times.
  await press(shift(page, /^Till on Tuesday/));
  if (isMobile) await press(shift(page, /^Till on Tuesday/));
  await expect(page.getByRole("dialog", { name: "Change shift" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The answer seen above might have been to an earlier change.
  await expect(page.getByText("Saving…")).toHaveCount(0);
  await page.reload();
  await show("Tue");
  await expect(shift(page, "Till on Tuesday, 9am to 5pm Ana Ben")).toBeVisible();
});

test("a finger can drag a name onto a shift, and still scroll the page", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Only for touch screens.");
  await start(page);
  await page.goto(`/app/rota?week=${nextWeek}`);
  const { swipe } = await aFinger(page);
  await swipe(await on(person(page, "Ben")), await time(page, 0, 9));
  await expect(shift(page, "Till on Monday, 9am to 5pm Ben")).toBeVisible();
  const [x, y] = await time(page, 0, 11);
  await swipe(await on(person(page, "Ana")), [x - 120, y]);
  await expect(shift(page, "Till on Monday, 9am to 5pm Ana Ben")).toBeVisible();

  // A swipe that starts on a shift moves the page, not the shift.
  const before = await page.evaluate(() => scrollY);
  await swipe([x - 120, y], [x - 120, y - 150]);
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
    const finger = await aFinger(page);
    const wednesday = page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: "Wed" });
    // So close to the team that holding something there would scroll the page, on anything else.
    const strip = (await page.getByRole("region", { name: "Team" }).boundingBox())!;
    await wednesday.evaluate((button, y) => scrollBy(0, button.getBoundingClientRect().bottom - y), strip.y - 10);
    await finger.down(await on(person(page, "Ben")));
    await finger.by(0, -45);
    await finger.to(await on(wednesday));
    await expect(page.getByRole("heading", { name: "Wednesday" })).toBeVisible();
    // Holding it just above the team scrolls down to the evening.
    await finger.to([200, strip.y - 10]);
    await scrolled(page);
    await finger.to(await time(page, 2, 21));
    await finger.up();
    await expect(shift(page, "Till on Wednesday, 9pm to 5am Ben")).toBeVisible();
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

test("a finger can change a shift's times, move it and open it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Only for touch screens.");
  await start(page);
  await page.goto(`/app/rota?week=${nextWeek}`);
  const finger = await aFinger(page);
  const till = page.locator("[data-shift]");
  const height = async () => Math.round((await till.boundingBox())!.height);
  /** Where the shift can be touched, in the middle of the screen. */
  const middle = async (): Promise<Point> => {
    const [x, y] = await time(page, 0, 12);
    return [x - 120, y];
  };

  // An empty time makes a shift, with its ends ready to drag.
  await page.touchscreen.tap(...(await time(page, 0, 9)));
  await chooseSkills(page, "Till");
  await expect(till).toHaveAccessibleName("Till on Monday, 9am to 5pm Nobody yet");
  await pull(page, finger, "to", 2);
  // It stretches along with the finger.
  await expect.poll(height).toBe(10 * HOUR - 2);
  await finger.up();
  await expect(till).toHaveAccessibleName("Till on Monday, 9am to 7pm Nobody yet");
  await pull(page, finger, "from", -0.5);
  await finger.up();
  await expect(till).toHaveAccessibleName("Till on Monday, 8:30am to 7pm Nobody yet");
  await expect.poll(height).toBe(10.5 * HOUR - 2);

  // Swiping over it only scrolls. Holding it first picks it up, and nothing scrolls.
  let from = await middle();
  let before = await page.evaluate(() => scrollY);
  await finger.swipe(from, [from[0], from[1] - 100]);
  await scrolled(page, before);
  await expect(till).toHaveAccessibleName("Till on Monday, 8:30am to 7pm Nobody yet");
  from = await middle();
  before = await page.evaluate(() => scrollY);
  const hold = async () => {
    await finger.down(from);
    // It says what's being held.
    await expect(page.locator("p", { hasText: /^Till$/ })).toBeVisible();
  };
  await hold();
  await finger.by(0, HOUR);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await finger.up();
  await expect(till).toHaveAccessibleName("Till on Monday, 9:30am to 8pm Nobody yet");

  // Slipping onto the team doesn't take it off the rota.
  await hold();
  await finger.to(await on(person(page, "Ana")));
  await finger.up();
  await expect(till).toHaveCount(1);
  await page.getByRole("button", { name: "Undo" }).tap();
  await expect(till).toHaveAccessibleName("Till on Monday, 9:30am to 8pm Nobody yet");

  // Another day is just a button away, however far down the page is.
  from = await middle();
  const wednesday = (await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: "Wed" }).boundingBox())!;
  await hold();
  await finger.to([wednesday.x + 20, wednesday.y + 20]);
  await expect(page.getByRole("heading", { name: "Wednesday" })).toBeVisible();
  await finger.to(from);
  await saved(page, finger.up);
  await expect(till).toHaveAccessibleName("Till on Wednesday, 9:30am to 8pm Nobody yet");

  // It's still picked, so another tap opens it. So does the button.
  const dialog = page.getByRole("dialog", { name: "Change shift" });
  await page.touchscreen.tap(...from);
  await expect(dialog.getByLabel("Finishes")).toHaveValue("20:00");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.touchscreen.tap(...from);
  await expect(till).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: "Edit" }).tap();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");

  // Beside it, a tap only lets go. The next one adds a shift.
  await page.touchscreen.tap(...from);
  await expect(till).toHaveAttribute("aria-current", "true");
  await page.touchscreen.tap(...(await time(page, 2, 12)));
  await expect(page.locator("[data-end]")).toHaveCount(0);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.touchscreen.tap(...(await time(page, 2, 12)));
  await expect(page.getByRole("menu")).toBeVisible();
});

test("a shift goes back if someone would be in two places", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Dropping someone twice is above.");
  await start(page);
  await page.goto(`/app/rota?week=${nextWeek}`);
  const finger = await aFinger(page);
  await finger.swipe(await on(person(page, "Ben")), await time(page, 0, 7));
  await finger.swipe(await on(person(page, "Ben")), await time(page, 0, 16));
  const early = shift(page, "Till on Monday, 7am to 3pm Ben");
  await expect(early).toBeVisible();
  await expect(shift(page, /^Till on Monday, 4pm to midnight .*Ben$/)).toBeVisible();
  // There's an hour to spare after it, and its end can go all the way there.
  await pull(page, finger, "to", 1);
  await finger.up();
  await expect(shift(page, /^Till on Monday, 4pm to 1am .*Ben$/)).toBeVisible();

  const height = async () => Math.round((await early.boundingBox())!.height);
  const [x, y] = await time(page, 0, 14);
  await page.touchscreen.tap(x - 120, y);
  await expect(early).toHaveAttribute("aria-current", "true");
  await pull(page, finger, "to", 2);
  await expect.poll(height).toBe(10 * HOUR - 2);
  await finger.up();
  await expect(page.getByText("Ben is already working at that time on Monday.").last()).toBeVisible();
  expect(await height()).toBe(8 * HOUR - 2);
});

test("a tablet on its side has handles too", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Only for touch screens.");
  await start(page);
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto(`/app/rota?week=${nextWeek}`);
  const finger = await aFinger(page);
  await finger.swipe(await on(person(page, "Ben")), await time(page, 0, 9));
  await expect(shift(page, "Till on Monday, 9am to 5pm Ben")).toBeVisible();
  const [[start9], [end7]] = [await time(page, 0, 17), await time(page, 0, 19)];
  await finger.down(await on(page.locator('[data-end="to"]')));
  await finger.by(end7 - start9, 0);
  await finger.up();
  await expect(shift(page, "Till on Monday, 9am to 7pm Ben")).toBeVisible();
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
