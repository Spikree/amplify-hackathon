import { expect, test, type Page } from "@playwright/test";
import { backendUrl } from "../local-backend";
import { addShifts, nextWeek, start } from "./cornerCafe";

test.skip(!backendUrl, "Needs the local backend: run `aws amplifygen3 local run` first.");

const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("a staff link shows someone their own shifts, and keeps up with the rota", async ({ page, browser, isMobile }) => {
  addShifts(await start(page));
  const dialog = page.getByRole("dialog");
  const openLink = async () => {
    await page.goto("/app/staff");
    await page.getByRole("button", { name: "Actions for Ana" }).press("Enter");
    await page.getByRole("menuitem", { name: "Staff link" }).click();
  };
  await openLink();
  await dialog.getByRole("button", { name: "Make link" }).click();
  const link = await dialog.getByLabel("Private link").inputValue();
  await expect(dialog.getByRole("heading", { name: "Send this link to Ana" })).toBeVisible();
  await noSideways(page);

  // On Ana's own phone, which has never logged in.
  const phone = await browser.newContext({ baseURL: new URL(link).origin, viewport: page.viewportSize(), isMobile, hasTouch: isMobile });
  const ana = await phone.newPage();
  const errors: string[] = [];
  ana.on("pageerror", (error) => errors.push(error.message));
  const secret = new URL(link).hash.slice(1);
  expect(secret).toHaveLength(43);
  const told: string[] = [];
  ana.on("request", (request) => {
    const { referer = "" } = request.headers();
    if (`${request.url().split("#")[0]} ${referer}`.includes(secret)) told.push(request.url());
  });
  await ana.goto(link);
  await expect(ana.getByRole("heading", { name: "Your shifts" })).toBeVisible();
  const next = ana.getByRole("region", { name: "Next shift" });
  await expect(next).toContainText("9am to 5pm");
  await expect(next).toContainText("Till");
  await expect(ana.getByText("Ana, Corner Cafe")).toBeVisible();
  await expect(ana.getByRole("listitem")).toHaveCount(2);
  await expect(ana.getByText("Not planned yet.")).toBeVisible();
  await expect(ana.getByText(/Ben|07700/)).toHaveCount(0);
  await noSideways(ana);

  // The manager takes Ana off Monday, and it's gone when Ana looks again.
  const show = async (day: string) => {
    if (isMobile) await page.getByRole("group", { name: "Day to show" }).getByRole("button", { name: day }).click();
  };
  await page.goto(`/app/rota?week=${nextWeek}`);
  await show("Mon");
  const till = page.getByRole("button", { name: /^Till on Monday/ });
  await till.click();
  if (isMobile && !(await dialog.count())) await till.click();
  await dialog.getByRole("button", { name: "Remove shift" }).click();
  await expect(till).toHaveCount(0);
  await expect(async () => {
    await ana.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(ana.getByRole("listitem")).toHaveCount(1, { timeout: 500 });
  }).toPass();
  await expect(next).toContainText("Keys");

  // With no signal, what was there stays.
  await phone.setOffline(true);
  await ana.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(ana.getByText("this might be out of date")).toBeVisible();
  await expect(ana.getByRole("listitem")).toHaveCount(1);
  await phone.setOffline(false);

  // The manager chooses how far ahead it goes.
  await page.goto("/app/settings");
  await page.getByLabel("Shifts staff can see").selectOption("This week only");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await ana.reload();
  await expect(ana.getByText("You have no shifts coming up.")).toBeVisible();
  await expect(ana.getByRole("heading", { name: "Next week" })).toHaveCount(0);

  // A new link stops the old one.
  await openLink();
  await expect(dialog.getByText("They’ve had one since")).toBeVisible();
  await dialog.getByRole("button", { name: "Replace link" }).click();
  await expect(dialog.getByLabel("Private link")).not.toHaveValue(link);
  const second = await dialog.getByLabel("Private link").inputValue();
  await ana.reload();
  await expect(ana.getByRole("heading", { name: "This link doesn’t work" })).toBeVisible();
  await ana.goto(second);
  await expect(ana.getByRole("heading", { name: "Your shifts" })).toBeVisible();
  await openLink();
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByText("Ana’s link is off")).toBeVisible();
  await ana.reload();
  await expect(ana.getByRole("heading", { name: "This link doesn’t work" })).toBeVisible();

  // The secret was never in an address the server sees.
  expect(told).toEqual([]);
  expect(errors).toEqual([]);
  await phone.close();
});

test("the staff page without a link says what to do", async ({ page }) => {
  await page.goto("/me");
  await expect(page.getByRole("heading", { name: "This link doesn’t work" })).toBeVisible();
  await expect(page.getByText("Ask your manager for a new one.")).toBeVisible();
});
