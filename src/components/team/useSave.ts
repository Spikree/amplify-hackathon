import { useState } from "react";
import type { SaveResult } from "@/server/save";

/** Runs a change. If the server can't be reached, that's a message like any other. */
export const tryChange = <T extends SaveResult>(change: () => Promise<T>): Promise<T | (SaveResult & { ok: false })> =>
  change().catch(() => ({
    ok: false as const,
    message: "We can’t reach the server. Check your connection and try again.",
  }));

/** Runs one change at a time, and keeps the message if it's refused. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function save<T extends SaveResult>(
    change: () => Promise<T>,
    onDone?: (result: T & { ok: true }) => void,
  ) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    const result = await tryChange(change);
    if (!result.ok) setProblem(result.message);
    else onDone?.(result as T & { ok: true });
    setBusy(false);
  }
  return { busy, problem, save, clear: () => setProblem("") };
}
