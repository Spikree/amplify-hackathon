import { expect, test, type Page } from "@playwright/test";
import { addDays, dayAt, mondayOf } from "../../src/rota/time";

// The demo shows the app's own pages, which have tests of their own. These are for what's different:
// everything stays in the browser. What the made-up cafe looks like is checked in tests/demo.test.ts.

const nextWeek = addDays(mondayOf(dayAt(Date.now(), "Europe/London")), 7);

const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const tip = (page: Page) => page.getByRole("complementary", { name: "Tip" });
const week = (page: Page) => page.getByRole("region", { name: "The week" });
const panel = (page: Page) => page.getByRole("region", { name: "Repair" });
const findWeakSpots = (page: Page) => page.getByRole("button", { name: /weak spots$/i });
const results = (page: Page) => page.getByRole("region", { name: "Results" });
const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

async function open(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();
  await expect(title(page, name)).toBeVisible();
}

/** A phone shows one day at a time. */
async function show(page: Page, day: string) {
  const days = page.getByRole("group", { name: "Day to show" });
  if (await days.isVisible()) await days.getByRole("button", { name: day }).click();
}

/** Says who is out from the page that's open, for one shift. */
async function markOut(page: Page, name: string, shift: string) {
  const dialog = page.getByRole("dialog");
  await page.getByRole("link", { name: "Someone’s out" }).or(page.getByRole("button", { name: "Someone’s out" })).click();
  await dialog.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await dialog.getByRole("radio", { name: shift }).check();
  await dialog.getByRole("button", { name: "Find cover" }).click();
  await expect(dialog).toHaveCount(0);
}

const say = (page: Page, name: string, answer: string) =>
  panel(page).getByRole("group", { name: `What ${name} said` }).getByRole("button", { name: answer }).click();

test("is the whole app, and never needs the network once it's open", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/demo", { waitUntil: "networkidle" });
  const requests: string[] = [];
  // Chrome looks for the tab's icon again each time the address changes, on any site.
  page.on("request", (request) => !/icon/.test(request.url()) && requests.push(request.url()));
  await context.setOffline(true);

  await expect(title(page, "Overview")).toBeVisible();
  await expect(page.getByText("It’s 6am on Monday at a made-up cafe.")).toBeVisible();
  for (const name of ["Rota", "Staff", "Skills", "Managers", "Settings"]) {
    await open(page, name);
    await expect(page).toHaveURL(`/demo/${name.toLowerCase()}`);
    await expect(page).toHaveTitle(`${name} | Covered demo`);
    await expect(tip(page)).toBeVisible();
    await noSideways(page);
  }
  await page.goBack();
  await expect(title(page, "Managers")).toBeVisible();
  await page.goForward();
  await expect(title(page, "Settings")).toBeVisible();

  // Who could cover is worked out here too.
  await open(page, "Overview");
  await markOut(page, "Sam", "Keys on Wednesday, 7am to 2pm");
  await expect(panel(page).getByRole("heading", { name: "Fixed if 3 people say yes" })).toBeVisible();
  await noSideways(page);
  await say(page, "Jo", "Said yes");
  await say(page, "Charlie", "Said no");
  await expect(panel(page).getByRole("group", { name: "What Charlie said" })).toHaveCount(0);
  const change = panel(page).getByRole("button", { name: "Change the rota" });
  await expect(change).toHaveAttribute("aria-disabled", "true");
  while ((await change.getAttribute("aria-disabled")) === "true") {
    await panel(page).getByRole("button", { name: "Said yes", pressed: false }).first().click();
  }
  await change.click();
  await expect(page.getByText("Rota changed. That’s all covered.")).toBeVisible();
  await show(page, "Wed");
  const keys = week(page).getByRole("button", { name: /^Keys on Wednesday, 7am to 2pm/ });
  await expect(keys).toContainText("Jo");

  // So are the weak spots, and the staff view is here as well.
  await findWeakSpots(page).click();
  await expect(results(page).getByRole("heading", { name: /^\d+ weak spots$/ })).toBeVisible();
  await page.getByRole("button", { name: "Back to the rota" }).click();
  await page.getByRole("link", { name: "What staff see" }).click();
  await expect(title(page, "Your shifts")).toBeVisible();
  await expect(page.getByText("Sam, Juniper Cafe")).toBeVisible();
  await noSideways(page);
  await page.getByRole("link", { name: "Back to the rota" }).click();
  await expect(title(page, "Rota")).toBeVisible();
  expect(requests).toEqual([]);

  // It's all still there later.
  await context.setOffline(false);
  await page.reload();
  await show(page, "Wed");
  await expect(keys).toContainText("Jo");
  await open(page, "Overview");
  await page.getByText(/^Covered in/).first().click();
  await expect(page.getByText("Sam was marked as out").first()).toBeVisible();
  await expect(page.getByText("Charlie said no")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a link from the home page shows something straight away, even on a slow connection", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  let arrive = () => {};
  const held = new Promise<void>((done) => (arrive = done));
  await page.route(/\/demo\b/, async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("link", { name: "Test the demo’s rota" }).click();
  await expect(title(page, "Demo")).toBeVisible();
  arrive();
  await expect(title(page, "Rota")).toBeVisible();
});

test("the home page's numbers about its weak spots are right", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("On the demo’s rota, 47 tests find 15 weak spots.")).toBeVisible();
  await expect(page.getByText("Clears 9 of 15 weak spots")).toBeVisible();
  await page.getByRole("link", { name: "Test the demo’s rota" }).click();
  await findWeakSpots(page).click();
  await expect(results(page).getByRole("heading", { name: "15 weak spots" })).toBeVisible();
  await expect(results(page)).toContainText("That’s 47 tests.");
  const training = results(page).getByRole("region", { name: "Training that would help" });
  await expect(training.getByRole("listitem").first()).toContainText("One more person with Keys");
  await expect(training.getByRole("listitem").first()).toContainText("Clears 9 of 15 weak spots");
  await noSideways(page);
  await results(page).getByRole("button", { name: /Keys on Tuesday, 7am to 2pm, has no backup/ }).click();
  await expect(page.getByRole("heading", { name: "What if Sam was out on Tuesday? Nobody could cover." })).toBeVisible();
  await expect(page.getByText("This is only a test. The real rota hasn’t changed.")).toBeVisible();
});

test("a staff link opens in this browser, and keeps up with the rota", async ({ page, context }) => {
  await page.goto("/demo/staff");
  await page.getByRole("button", { name: "Actions for Charlie" }).press("Enter");
  await page.getByRole("menuitem", { name: "Staff link" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Make link" }).click();
  await expect(dialog).toContainText("The demo’s links only work in this browser, so open it yourself.");
  const opened = context.waitForEvent("page");
  await dialog.getByRole("link", { name: "Open link" }).click();
  const charlie = await opened;
  await expect(charlie.getByText("Charlie, Juniper Cafe")).toBeVisible();
  await expect(charlie.getByText("This is all your staff see: just their own shifts.")).toBeVisible();
  const next = charlie.getByRole("region", { name: "Next shift" });
  await expect(next).toContainText("Tomorrow");
  await expect(next).toContainText("10am to 5pm");
  await expect(next).not.toContainText("marked as out");

  // The manager's tab and theirs are the same cafe.
  await page.goto("/demo/rota");
  await markOut(page, "Charlie", "Till on Tuesday, 10am to 5pm");
  await expect(panel(page)).toBeVisible();
  await expect(async () => {
    await charlie.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(next).toContainText("You’re marked as out for this.", { timeout: 500 });
  }).toPass();

  // A link that was never made, or only part of one.
  await charlie.goto("/demo/me#nope");
  await expect(charlie.getByRole("heading", { name: "This link doesn’t work" })).toBeVisible();
});

test("tips stay closed, and a reset puts everything back in every tab", async ({ page, context }) => {
  await page.goto("/demo");
  await expect(tip(page)).toContainText("Imagine Sam rings");
  await tip(page).getByRole("button", { name: "Close tip" }).click();
  await expect(tip(page)).toHaveCount(0);

  await open(page, "Settings");
  await page.getByLabel("Team name").fill("Corner Cafe");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await expect(page.getByRole("banner").getByText("Corner Cafe").first()).toBeVisible();

  const other = await context.newPage();
  await other.goto("/demo");
  await expect(other.getByRole("banner").getByText("Corner Cafe").first()).toBeVisible();
  await expect(tip(other)).toHaveCount(0);

  await page.goto(`/demo/rota?week=${nextWeek}`);
  await expect(tip(page)).toContainText("Next week isn’t finished yet.");
  await expect(page.getByRole("button", { name: "See all 5" })).toBeVisible();
  await page.getByRole("button", { name: "Reset demo" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Reset the demo?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("banner").getByText("Corner Cafe").first()).toBeVisible();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await dialog.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText("Demo reset")).toBeVisible();
  await expect(page).toHaveURL("/demo/rota");
  for (const tab of [page, other]) {
    await expect(tab.getByRole("banner").getByText("Juniper Cafe").first()).toBeVisible();
    await expect(tip(tab)).toBeVisible();
  }
});

test("starts again from a cafe that's too damaged to show", async ({ page }) => {
  await page.goto("/demo");
  await expect(title(page, "Overview")).toBeVisible();
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      const kept = JSON.parse(localStorage.getItem(key)!);
      localStorage.setItem(key, JSON.stringify({ ...kept, cafe: {} }));
    }
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "The demo has stopped working" })).toBeVisible();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(title(page, "Overview")).toBeVisible();
  await expect(tip(page)).toBeVisible();
});

test("an invite says what would happen, and unknown pages don't exist", async ({ page }) => {
  await page.goto("/demo/managers");
  await page.getByRole("button", { name: "Invite manager" }).click();
  await page.goto(await page.getByLabel("Invite link").inputValue());
  await expect(title(page, "A new manager would join here")).toBeVisible();
  await page.getByRole("link", { name: "Back to Managers" }).click();
  await expect(title(page, "Managers")).toBeVisible();
  await expect(page.getByText("Invite from Nadia")).toBeVisible();

  for (const path of ["/demo/nope", "/demo/staff/nope"]) {
    await page.goto(path);
    await expect(title(page, "This page doesn’t exist")).toBeVisible();
  }
});
