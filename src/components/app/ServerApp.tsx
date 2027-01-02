"use client";

import { useRouter } from "next/navigation";
import { useMemo, type ReactNode } from "react";
import * as repairs from "@/lib/repairs";
import * as rota from "@/lib/rota";
import * as team from "@/lib/team";
import { createPool } from "@/worker/pool";
import { createSolver } from "@/worker/solver";
import { AppContext, type App } from "./App";

const server: Omit<App, "router"> = {
  actions: { ...team, ...rota, ...repairs },
  address: (path) => path,
  now: Date.now,
  createSolver,
  createPool,
  isDemo: false,
};

/** Around every page of the real app. Changes go to our server, which checks who is asking. */
export function ServerApp({ children }: { children: ReactNode }) {
  const router = useRouter();
  return <AppContext value={useMemo(() => ({ ...server, router }), [router])}>{children}</AppContext>;
}
