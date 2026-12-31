import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  resolve: { alias: { "@": path("./src"), "server-only": path("./tests/backend/server-only.ts") } },
  test: {
    projects: [
      { extends: true, test: { name: "logic", include: ["tests/*.test.ts"] } },
      {
        // Needs the local backend: `aws amplifygen3 local run`.
        extends: true,
        test: {
          name: "backend",
          include: ["tests/backend/*.test.ts"],
          setupFiles: ["tests/backend/setup.ts"],
        },
      },
    ],
  },
});
