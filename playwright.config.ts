import { defineConfig } from "@playwright/test";

const port = 3123;

// Uses the Chrome already on this computer. Run `npm run build` first.
export default defineConfig({
  testDir: "tests/browser",
  fullyParallel: true,
  use: { baseURL: `http://localhost:${port}`, channel: "chrome" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  webServer: { command: `npx next start -p ${port}`, port },
});
