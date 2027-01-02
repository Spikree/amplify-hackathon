"use client";

import Link from "next/link";
import type { useRouter } from "next/navigation";
import { createContext, useContext, type ComponentProps } from "react";
import type * as repairs from "@/lib/repairs";
import type * as rota from "@/lib/rota";
import type * as team from "@/lib/team";
import type { createPool } from "@/worker/pool";
import type { createSolver } from "@/worker/solver";

/** Every change the pages can make. */
export type Actions = Omit<typeof team, "createTeam" | "openInvite" | "rememberInvite" | "joinTeam"> &
  typeof rota &
  typeof repairs;

/**
 * What the pages are part of. In the app, changes go to our server (see ServerApp). The demo shows
 * the same pages, but everything stays in the browser (see DemoApp).
 */
export type App = {
  actions: Actions;
  router: Pick<ReturnType<typeof useRouter>, "push" | "replace" | "refresh">;
  /** Where one of the app's pages is, like "/app/rota". The demo's are somewhere else. */
  address: (path: string) => string;
  /** The demo has a clock of its own. */
  now: () => number;
  createSolver: typeof createSolver;
  createPool: typeof createPool;
  isDemo: boolean;
};

export const AppContext = createContext<App | null>(null);

export function useApp() {
  const app = useContext(AppContext);
  if (!app) throw new Error("This has to be inside ServerApp or DemoApp.");
  return app;
}

/** A link to one of the app's pages. */
export function AppLink({ href, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const { address, router, isDemo } = useApp();
  if (!isDemo) return <Link href={href} {...props} />;
  return (
    <Link
      {...props}
      href={address(href)}
      // The demo already has every page, so it changes them by itself, without the network.
      prefetch={false}
      onNavigate={(event) => {
        event.preventDefault();
        router.push(href);
      }}
    />
  );
}
