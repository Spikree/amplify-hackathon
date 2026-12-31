import { defineConfig } from "@playwright/test";
import { backendEnv, testHost, testOrigin, testPort } from "./tests/local-backend";

// Uses the Chrome already on this computer. Run `npm run build` first.
// The login and team tests also need the local backend: `aws amplifygen3 local run`.
// "Browser has been closed" on a Mac: see Tests in docs/deploying.md.
export default defineConfig({
  testDir: "tests/browser",
  fullyParallel: true,
  use: { baseURL: testOrigin, channel: "chrome" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  webServer: {
    command: `npx next start -H ${testHost} -p ${testPort}`,
    url: testOrigin,
    env: backendEnv,
  },
});
