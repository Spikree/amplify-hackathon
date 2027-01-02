import { useEffect, type ReactNode } from "react";
import { AppContext, type App } from "@/components/app/App";
import { actions, now, refresh } from "@/demo/store";
import { createPool } from "@/worker/pool";
import { createSolver } from "@/worker/solver";

/** "/app/rota" is at "/demo/rota", and "/me" is at "/demo/me". */
const address = (path: string) => path.replace(/^(\/app)?/, "/demo");

/**
 * Loaded with the page, and shared by everything on it. So nothing is fetched after that, and the
 * demo still works if the connection drops.
 */
let workers: { solver: ReturnType<typeof createSolver>; pool: ReturnType<typeof createPool> } | undefined;
const loaded = () => (workers ??= { solver: createSolver(), pool: createPool() });
function unload() {
  workers?.solver.close();
  workers?.pool.close();
  workers = undefined;
}

const demo: App = {
  actions,
  address,
  now,
  // Every page is here already. Next.js notices the new address, and nothing has to be fetched.
  router: {
    push(path) {
      window.history.pushState(null, "", address(path));
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    replace: (path) => window.history.replaceState(null, "", address(path)),
    refresh,
  },
  createSolver() {
    const { solver } = loaded();
    return { ...solver, close: solver.ignore };
  },
  createPool: () => ({ ...loaded().pool, close() {} }),
  isDemo: true,
};

/** Around every page of the demo. Changes stay in the visitor's browser. */
export const DemoApp = ({ children }: { children: ReactNode }) => <AppContext value={demo}>{children}</AppContext>;

/** Loads the workers with the page, not when they're first needed. */
export function useWorkers() {
  useEffect(() => {
    loaded();
    return unload;
  }, []);
}
